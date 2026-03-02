import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { Task } from '../tasks/entities/task.entity.js';
import { TaskProcessor } from './task.processor.js';
import { MockModule } from '../mock/mock.module.js';
import { REDIS_CLIENT } from './redis.provider.js';
import { getRedisConfig } from '../config/redis.config.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Task]),
    BullModule.registerQueue(
      { name: 'tasks' },
      { name: 'tasks-dead-letter' },
    ),
    MockModule,
    ConfigModule,
  ],
  providers: [
    TaskProcessor,
    {
      provide: REDIS_CLIENT,
      useFactory: (configService: ConfigService) => {
        const config = getRedisConfig(configService);
        return new Redis({
          host: config.host,
          port: config.port,
          maxRetriesPerRequest: null,
        });
      },
      inject: [ConfigService],
    },
  ],
})
export class WorkerModule {}
