import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { MetricsService } from './metrics.service.js';
import { MetricsResponseDto } from './dto/metrics-response.dto.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';

@ApiTags('Metrics')
@ApiBearerAuth()
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Get task metrics (ADMIN only)' })
  @ApiResponse({ status: 200, description: 'Metrics data', type: MetricsResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden (not ADMIN)', type: ErrorResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized', type: ErrorResponseDto })
  async getMetrics(): Promise<MetricsResponseDto> {
    return this.metricsService.getMetrics();
  }
}
