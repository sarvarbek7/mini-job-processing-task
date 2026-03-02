import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Job } from 'bullmq';
import Redis from 'ioredis';
import { Task } from '../tasks/entities/task.entity.js';
import { TaskStatus } from '../common/enums/task-status.enum.js';
import { MockService } from '../mock/mock.service.js';
import { RATE_LIMIT_CONFIG } from '../config/rate-limit.config.js';
import { InjectRedis } from './redis.provider.js';

@Processor('tasks', {
  concurrency: 5,
  limiter: {
    max: 10,
    duration: 1000,
  },
})
export class TaskProcessor extends WorkerHost {
  private readonly logger = new Logger(TaskProcessor.name);

  constructor(
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
    @InjectRedis()
    private readonly redis: Redis,
    private readonly mockService: MockService,
  ) {
    super();
  }

  async process(job: Job<{ taskId: string }>): Promise<any> {
    const { taskId } = job.data;
    this.logger.log(`Processing job ${job.id} for task ${taskId} (attempt ${job.attemptsMade + 1})`);

    // 1. Atomic state transition: PENDING -> PROCESSING
    //    This prevents double-processing at the DB level.
    const updateResult = await this.taskRepository
      .createQueryBuilder()
      .update(Task)
      .set({
        status: TaskStatus.PROCESSING,
        started_at: new Date(),
      })
      .where('id = :id', { id: taskId })
      .andWhere('status IN (:...statuses)', {
        statuses: [TaskStatus.PENDING, TaskStatus.PROCESSING],
      })
      .execute();

    if (updateResult.affected === 0) {
      const task = await this.taskRepository.findOne({ where: { id: taskId } });
      this.logger.warn(
        `Task ${taskId} cannot be processed. Current status: ${task?.status ?? 'NOT FOUND'}`,
      );
      return { skipped: true, reason: `Task in unexpected state: ${task?.status}` };
    }

    // 2. Rate limiting check (sliding window via Redis)
    const task = await this.taskRepository.findOne({ where: { id: taskId } });
    if (!task) {
      this.logger.error(`Task ${taskId} not found after state transition`);
      throw new Error(`Task ${taskId} not found`);
    }

    const rateLimitApplied = await this.checkRateLimit(task.type);
    if (!rateLimitApplied) {
      // Rate limit exceeded: revert to PENDING and throw to trigger retry with backoff
      await this.taskRepository.update(taskId, {
        status: TaskStatus.PENDING,
        started_at: null,
      });
      this.logger.warn(`Rate limit exceeded for type "${task.type}". Re-queuing task ${taskId}.`);
      throw new Error(`Rate limit exceeded for task type "${task.type}"`);
    }

    // 3. Process the task using MockService
    try {
      const result = await this.mockService.processTask(task.payload);

      // Mark COMPLETED
      await this.taskRepository.update(taskId, {
        status: TaskStatus.COMPLETED,
        completed_at: new Date(),
        attempts: task.attempts + 1,
      });

      this.logger.log(`Task ${taskId} completed successfully`);
      return result;
    } catch (error: any) {
      const errorMessage = error.message || 'Unknown error';
      const newAttempts = task.attempts + 1;

      this.logger.error(`Task ${taskId} failed (attempt ${newAttempts}): ${errorMessage}`);

      // Check if this is the last attempt
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 3)) {
        // Permanent failure → mark FAILED
        await this.taskRepository.update(taskId, {
          status: TaskStatus.FAILED,
          last_error: errorMessage,
          attempts: newAttempts,
        });
        this.logger.error(`Task ${taskId} permanently failed after ${newAttempts} attempts`);

        // Move to dead-letter queue
        await this.moveToDeadLetter(task, errorMessage);
      } else {
        // Temporary failure → update attempts/error, keep PENDING for retry
        await this.taskRepository.update(taskId, {
          status: TaskStatus.PENDING,
          last_error: errorMessage,
          attempts: newAttempts,
          started_at: null,
        });
      }

      throw error; // Let BullMQ handle retry
    }
  }

  /**
   * Sliding window rate limiter using Redis.
   * Returns true if request is allowed, false if rate limit exceeded.
   */
  private async checkRateLimit(taskType: string): Promise<boolean> {
    const config = RATE_LIMIT_CONFIG[taskType];
    if (!config) {
      return true; // No rate limit configured for this type
    }

    const key = `ratelimit:${taskType}`;
    const now = Date.now();
    const windowStart = now - config.windowSeconds * 1000;

    // Use Redis transaction for atomicity
    const multi = this.redis.multi();
    multi.zremrangebyscore(key, '-inf', windowStart.toString());
    multi.zcard(key);
    multi.zadd(key, now.toString(), `${now}-${Math.random()}`);
    multi.expire(key, config.windowSeconds);

    const results = await multi.exec();
    if (!results) return true;

    const currentCount = results[1][1] as number;
    if (currentCount >= config.max) {
      // Remove the entry we just added since we're rejecting
      this.redis.zremrangebyscore(key, now.toString(), now.toString());
      return false;
    }

    return true;
  }

  /**
   * Move permanently failed task to dead-letter queue.
   */
  private async moveToDeadLetter(task: Task, error: string): Promise<void> {
    try {
      const { Queue } = await import('bullmq');
      const deadLetterQueue = new Queue('tasks-dead-letter', {
        connection: {
          host: this.redis.options.host || 'localhost',
          port: this.redis.options.port || 6379,
        },
      });

      await deadLetterQueue.add('dead-letter', {
        taskId: task.id,
        type: task.type,
        payload: task.payload,
        error,
        failedAt: new Date().toISOString(),
        attempts: task.attempts,
      });

      await deadLetterQueue.close();
      this.logger.log(`Task ${task.id} moved to dead-letter queue`);
    } catch (err) {
      this.logger.error(`Failed to move task ${task.id} to dead-letter queue: ${err}`);
    }
  }
}
