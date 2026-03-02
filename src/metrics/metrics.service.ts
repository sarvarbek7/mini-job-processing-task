import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Task } from '../tasks/entities/task.entity.js';
import { MetricsResponseDto } from './dto/metrics-response.dto.js';

@Injectable()
export class MetricsService {
  private readonly logger = new Logger(MetricsService.name);

  constructor(
    @InjectRepository(Task)
    private readonly taskRepository: Repository<Task>,
  ) {}

  async getMetrics(): Promise<MetricsResponseDto> {
    // Total tasks
    const totalTasks = await this.taskRepository.count();

    // Counts by status
    const statusCounts = await this.taskRepository
      .createQueryBuilder('task')
      .select('task.status', 'status')
      .addSelect('COUNT(*)::int', 'count')
      .groupBy('task.status')
      .getRawMany();

    // Average processing time (completed_at - started_at) in ms
    const avgResult = await this.taskRepository
      .createQueryBuilder('task')
      .select(
        'AVG(EXTRACT(EPOCH FROM (task.completed_at - task.started_at)) * 1000)',
        'avg_ms',
      )
      .where('task.status = :status', { status: 'COMPLETED' })
      .andWhere('task.completed_at IS NOT NULL')
      .andWhere('task.started_at IS NOT NULL')
      .getRawOne();

    const averageProcessingTimeMs = avgResult?.avg_ms
      ? Math.round(parseFloat(avgResult.avg_ms) * 100) / 100
      : null;

    return {
      totalTasks,
      countsByStatus: statusCounts,
      averageProcessingTimeMs,
    };
  }
}
