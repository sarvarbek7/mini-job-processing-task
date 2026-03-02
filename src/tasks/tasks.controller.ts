import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Query,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
} from '@nestjs/swagger';
import { TasksService } from './tasks.service.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { TaskFilterDto } from './dto/task-filter.dto.js';
import { TaskResponseDto, TaskListResponseDto } from './dto/task-response.dto.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';

@ApiTags('Tasks')
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new task (idempotent via idempotencyKey)' })
  @ApiResponse({ status: 201, description: 'Task created', type: TaskResponseDto })
  @ApiResponse({ status: 200, description: 'Existing task returned (idempotent)', type: TaskResponseDto })
  @ApiResponse({ status: 400, description: 'Validation error', type: ErrorResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized', type: ErrorResponseDto })
  async create(
    @Body() dto: CreateTaskDto,
    @CurrentUser() user: { userId: string; role: Role },
  ) {
    const { task, isExisting } = await this.tasksService.createTask(
      dto,
      user.userId,
    );
    return task;
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a PENDING task' })
  @ApiParam({ name: 'id', description: 'Task UUID' })
  @ApiResponse({ status: 200, description: 'Task cancelled', type: TaskResponseDto })
  @ApiResponse({ status: 400, description: 'Task is not PENDING', type: ErrorResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden', type: ErrorResponseDto })
  @ApiResponse({ status: 404, description: 'Task not found', type: ErrorResponseDto })
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: { userId: string; role: Role },
  ) {
    return this.tasksService.cancelTask(id, user.userId, user.role);
  }

  @Get()
  @ApiOperation({ summary: 'List tasks with filters and pagination' })
  @ApiResponse({ status: 200, description: 'Task list', type: TaskListResponseDto })
  @ApiResponse({ status: 401, description: 'Unauthorized', type: ErrorResponseDto })
  async list(
    @Query() filters: TaskFilterDto,
    @CurrentUser() user: { userId: string; role: Role },
  ): Promise<TaskListResponseDto> {
    const result = await this.tasksService.listTasks(
      filters,
      user.userId,
      user.role,
    );
    return result;
  }

  @Post(':id/reprocess')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reprocess a FAILED task (ADMIN only)' })
  @ApiParam({ name: 'id', description: 'Task UUID' })
  @ApiResponse({ status: 200, description: 'Task reprocessed', type: TaskResponseDto })
  @ApiResponse({ status: 400, description: 'Task is not FAILED', type: ErrorResponseDto })
  @ApiResponse({ status: 403, description: 'Forbidden (not ADMIN)', type: ErrorResponseDto })
  @ApiResponse({ status: 404, description: 'Task not found', type: ErrorResponseDto })
  async reprocess(@Param('id', ParseUUIDPipe) id: string) {
    return this.tasksService.reprocessTask(id);
  }
}
