import { ApiProperty } from '@nestjs/swagger';

class StatusCountDto {
  @ApiProperty({ example: 'PENDING' })
  status: string;

  @ApiProperty({ example: 10 })
  count: number;
}

export class MetricsResponseDto {
  @ApiProperty({ example: 150, description: 'Total number of tasks' })
  totalTasks: number;

  @ApiProperty({ type: [StatusCountDto], description: 'Count of tasks grouped by status' })
  countsByStatus: StatusCountDto[];

  @ApiProperty({ example: 3200.5, description: 'Average processing time in milliseconds for completed tasks', nullable: true })
  averageProcessingTimeMs: number | null;
}
