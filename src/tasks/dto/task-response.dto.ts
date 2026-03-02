import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TaskStatus } from '../../common/enums/task-status.enum.js';
import { TaskPriority } from '../../common/enums/task-priority.enum.js';
import { PaginationMetaDto } from '../../common/dto/pagination-meta.dto.js';

export class TaskResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440001' })
  user_id: string;

  @ApiProperty({ example: 'email' })
  type: string;

  @ApiProperty({ enum: TaskPriority, example: TaskPriority.NORMAL })
  priority: TaskPriority;

  @ApiProperty({ example: { to: 'user@test.com', subject: 'Hello' } })
  payload: Record<string, any>;

  @ApiProperty({ enum: TaskStatus, example: TaskStatus.PENDING })
  status: TaskStatus;

  @ApiProperty({ example: 'unique-key-123' })
  idempotency_key: string;

  @ApiProperty({ example: 0 })
  attempts: number;

  @ApiPropertyOptional({ example: 'Connection timeout', nullable: true })
  last_error: string | null;

  @ApiPropertyOptional({ example: '2024-12-01T10:00:00Z', nullable: true })
  scheduled_at: Date | null;

  @ApiPropertyOptional({ example: '2024-12-01T10:00:01Z', nullable: true })
  started_at: Date | null;

  @ApiPropertyOptional({ example: '2024-12-01T10:00:04Z', nullable: true })
  completed_at: Date | null;

  @ApiProperty({ example: '2024-12-01T09:00:00Z' })
  created_at: Date;

  @ApiProperty({ example: '2024-12-01T10:00:04Z' })
  updated_at: Date;
}

export class TaskListResponseDto {
  @ApiProperty({ type: [TaskResponseDto] })
  data: TaskResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta: PaginationMetaDto;
}
