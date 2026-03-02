import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Task } from './entities/task.entity.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { TaskFilterDto } from './dto/task-filter.dto.js';
import { TaskStatus } from '../common/enums/task-status.enum.js';
import { TaskPriority } from '../common/enums/task-priority.enum.js';
import { Role } from '../common/enums/role.enum.js';

/**
 * BullMQ priority mapping:
 * BullMQ uses numeric priority where LOWER number = HIGHER priority.
 * We map: high=1, normal=5, low=10
 */
const PRIORITY_MAP: Record<TaskPriority, number> = {
  [TaskPriority.HIGH]: 1,
  [TaskPriority.NORMAL]: 5,
  [TaskPriority.LOW]: 10,
};

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);

  constructor(
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
    @InjectQueue('tasks')
    private readonly tasksQueue: Queue,
  ) {}

  /**
   * Create a task with idempotency.
   * If idempotencyKey already exists, return the existing task (HTTP 200 semantics).
   * Otherwise, create a new task and enqueue to BullMQ.
   */
  async createTask(
    dto: CreateTaskDto,
    userId: string,
  ): Promise<{ task: Task; isExisting: boolean }> {
    // Check for existing task with same idempotency key
    const existing = await this.taskRepository.findOne({
      where: { idempotency_key: dto.idempotencyKey },
    });
    if (existing) {
      this.logger.log(
        `Idempotent hit: task with key "${dto.idempotencyKey}" already exists (${existing.id})`,
      );
      return { task: existing, isExisting: true };
    }

    // Calculate delay for scheduled tasks
    let delay = 0;
    let scheduledAt: Date | null = null;
    if (dto.scheduledAt) {
      scheduledAt = new Date(dto.scheduledAt);
      const now = new Date();
      delay = Math.max(0, scheduledAt.getTime() - now.getTime());
    }

    // Persist task in DB
    const task = this.taskRepository.create({
      user_id: userId,
      type: dto.type,
      priority: dto.priority,
      payload: dto.payload,
      idempotency_key: dto.idempotencyKey,
      status: TaskStatus.PENDING,
      attempts: 0,
      scheduled_at: scheduledAt,
    });

    const savedTask = await this.taskRepository.save(task);

    // Enqueue to BullMQ
    await this.tasksQueue.add(
      'process-task',
      { taskId: savedTask.id },
      {
        jobId: savedTask.id,
        delay,
        priority: PRIORITY_MAP[dto.priority],
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000, // 2s base delay → 2s, 4s, 8s
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 },
      },
    );

    this.logger.log(
      `Task created: ${savedTask.id} (type=${dto.type}, priority=${dto.priority}, delay=${delay}ms)`,
    );
    return { task: savedTask, isExisting: false };
  }

  /**
   * Cancel a PENDING task.
   * USER can cancel only their own; ADMIN can cancel any.
   */
  async cancelTask(
    taskId: string,
    userId: string,
    userRole: Role,
  ): Promise<Task> {
    const task = await this.taskRepository.findOne({ where: { id: taskId } });
    if (!task) {
      throw new NotFoundException(`Task ${taskId} not found`);
    }

    // Authorization check
    if (userRole !== Role.ADMIN && task.user_id !== userId) {
      throw new ForbiddenException('You can only cancel your own tasks');
    }

    if (task.status !== TaskStatus.PENDING) {
      throw new BadRequestException(
        `Only PENDING tasks can be cancelled. Current status: ${task.status}`,
      );
    }

    // Remove from BullMQ queue
    try {
      const job = await this.tasksQueue.getJob(taskId);
      if (job) {
        await job.remove();
        this.logger.log(`Removed job ${taskId} from queue`);
      }
    } catch (err) {
      this.logger.warn(`Could not remove job ${taskId} from queue: ${err}`);
    }

    // Update DB
    task.status = TaskStatus.CANCELLED;
    task.updated_at = new Date();
    const saved = await this.taskRepository.save(task);
    this.logger.log(`Task cancelled: ${taskId}`);
    return saved;
  }

  /**
   * List tasks with filters + pagination.
   * Non-admin users only see their own tasks.
   */
  async listTasks(
    filters: TaskFilterDto,
    userId: string,
    userRole: Role,
  ): Promise<{ data: Task[]; meta: { page: number; limit: number; total: number } }> {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 10;

    const qb: SelectQueryBuilder<Task> = this.taskRepository
      .createQueryBuilder('task')
      .orderBy('task.created_at', 'DESC');

    // Role-based scoping
    if (userRole !== Role.ADMIN) {
      qb.andWhere('task.user_id = :userId', { userId });
    }

    // Filters
    if (filters.status) {
      qb.andWhere('task.status = :status', { status: filters.status });
    }
    if (filters.type) {
      qb.andWhere('task.type = :type', { type: filters.type });
    }
    if (filters.startDate) {
      qb.andWhere('task.created_at >= :startDate', {
        startDate: new Date(filters.startDate),
      });
    }
    if (filters.endDate) {
      qb.andWhere('task.created_at <= :endDate', {
        endDate: new Date(filters.endDate),
      });
    }

    // Pagination
    const total = await qb.getCount();
    const data = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();

    return { data, meta: { page, limit, total } };
  }

  /**
   * Reprocess a FAILED task (ADMIN only).
   * Resets status to PENDING and re-enqueues.
   * Design decision: keep the attempt count so the history is preserved.
   */
  async reprocessTask(taskId: string): Promise<Task> {
    const task = await this.taskRepository.findOne({ where: { id: taskId } });
    if (!task) {
      throw new NotFoundException(`Task ${taskId} not found`);
    }

    if (task.status !== TaskStatus.FAILED) {
      throw new BadRequestException(
        `Only FAILED tasks can be reprocessed. Current status: ${task.status}`,
      );
    }

    // Reset task state
    task.status = TaskStatus.PENDING;
    task.last_error = null;
    task.started_at = null;
    task.completed_at = null;
    task.updated_at = new Date();

    const saved = await this.taskRepository.save(task);

    // Calculate delay if scheduled_at is in the future
    let delay = 0;
    if (task.scheduled_at) {
      delay = Math.max(0, task.scheduled_at.getTime() - Date.now());
    }

    // Re-enqueue
    await this.tasksQueue.add(
      'process-task',
      { taskId: saved.id },
      {
        jobId: `${saved.id}-reprocess-${Date.now()}`,
        delay,
        priority: PRIORITY_MAP[task.priority],
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 5000 },
      },
    );

    this.logger.log(`Task reprocessed: ${taskId}`);
    return saved;
  }
}
