import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsEnum,
  IsObject,
  IsOptional,
  IsDateString,
  MaxLength,
} from 'class-validator';
import { TaskPriority } from '../../common/enums/task-priority.enum.js';

export class CreateTaskDto {
  @ApiProperty({ example: 'email', description: 'Task type (e.g., email, report)' })
  @IsString()
  @MaxLength(100)
  type: string;

  @ApiProperty({ enum: TaskPriority, example: TaskPriority.NORMAL, description: 'Task priority' })
  @IsEnum(TaskPriority)
  priority: TaskPriority;

  @ApiProperty({ example: { to: 'user@test.com', subject: 'Hello' }, description: 'Task payload (JSON object)' })
  @IsObject()
  payload: Record<string, any>;

  @ApiProperty({ example: 'unique-key-123', description: 'Idempotency key to prevent duplicate tasks' })
  @IsString()
  @MaxLength(255)
  idempotencyKey: string;

  @ApiPropertyOptional({ example: '2024-12-01T10:00:00Z', description: 'Schedule task for future execution (ISO 8601)' })
  @IsOptional()
  @IsDateString()
  scheduledAt?: string;
}
