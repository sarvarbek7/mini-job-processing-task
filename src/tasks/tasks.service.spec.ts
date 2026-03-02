import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TasksService } from './tasks.service.js';
import { Task } from './entities/task.entity.js';
import { TaskStatus } from '../common/enums/task-status.enum.js';
import { TaskPriority } from '../common/enums/task-priority.enum.js';
import { Role } from '../common/enums/role.enum.js';

describe('TasksService', () => {
  let service: TasksService;
  let taskRepo: any;
  let queue: any;

  beforeEach(async () => {
    taskRepo = {
      findOne: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    queue = {
      add: jest.fn().mockResolvedValue({}),
      getJob: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TasksService,
        { provide: getRepositoryToken(Task), useValue: taskRepo },
        { provide: getQueueToken('tasks'), useValue: queue },
      ],
    }).compile();

    service = module.get<TasksService>(TasksService);
  });

  describe('createTask', () => {
    it('should return existing task if idempotencyKey already exists', async () => {
      const existingTask = { id: 'existing-id', idempotency_key: 'key-1', status: TaskStatus.PENDING };
      taskRepo.findOne.mockResolvedValue(existingTask);

      const result = await service.createTask(
        {
          type: 'email',
          priority: TaskPriority.NORMAL,
          payload: {},
          idempotencyKey: 'key-1',
        },
        'user-id',
      );

      expect(result.isExisting).toBe(true);
      expect(result.task).toEqual(existingTask);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('should create and enqueue a new task', async () => {
      taskRepo.findOne.mockResolvedValue(null);
      const newTask = {
        id: 'new-id',
        type: 'email',
        priority: TaskPriority.HIGH,
        idempotency_key: 'key-2',
        status: TaskStatus.PENDING,
      };
      taskRepo.create.mockReturnValue(newTask);
      taskRepo.save.mockResolvedValue(newTask);

      const result = await service.createTask(
        {
          type: 'email',
          priority: TaskPriority.HIGH,
          payload: { to: 'a@b.com' },
          idempotencyKey: 'key-2',
        },
        'user-id',
      );

      expect(result.isExisting).toBe(false);
      expect(result.task.id).toBe('new-id');
      expect(queue.add).toHaveBeenCalledWith(
        'process-task',
        { taskId: 'new-id' },
        expect.objectContaining({
          priority: 1, // HIGH maps to 1
          jobId: 'new-id',
        }),
      );
    });
  });

  describe('cancelTask', () => {
    it('should throw NotFoundException if task does not exist', async () => {
      taskRepo.findOne.mockResolvedValue(null);

      await expect(
        service.cancelTask('non-existent', 'user-id', Role.USER),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException if task is not PENDING', async () => {
      taskRepo.findOne.mockResolvedValue({
        id: 'task-1',
        user_id: 'user-id',
        status: TaskStatus.PROCESSING,
      });

      await expect(
        service.cancelTask('task-1', 'user-id', Role.USER),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ForbiddenException if USER tries to cancel another users task', async () => {
      taskRepo.findOne.mockResolvedValue({
        id: 'task-1',
        user_id: 'other-user-id',
        status: TaskStatus.PENDING,
      });

      await expect(
        service.cancelTask('task-1', 'user-id', Role.USER),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow ADMIN to cancel any PENDING task', async () => {
      const task = {
        id: 'task-1',
        user_id: 'other-user-id',
        status: TaskStatus.PENDING,
      };
      taskRepo.findOne.mockResolvedValue(task);
      taskRepo.save.mockResolvedValue({ ...task, status: TaskStatus.CANCELLED });
      queue.getJob.mockResolvedValue({ remove: jest.fn() });

      const result = await service.cancelTask('task-1', 'admin-id', Role.ADMIN);

      expect(result.status).toBe(TaskStatus.CANCELLED);
    });

    it('should allow USER to cancel their own PENDING task', async () => {
      const task = {
        id: 'task-1',
        user_id: 'user-id',
        status: TaskStatus.PENDING,
      };
      taskRepo.findOne.mockResolvedValue(task);
      taskRepo.save.mockResolvedValue({ ...task, status: TaskStatus.CANCELLED });
      queue.getJob.mockResolvedValue(null);

      const result = await service.cancelTask('task-1', 'user-id', Role.USER);

      expect(result.status).toBe(TaskStatus.CANCELLED);
    });
  });
});
