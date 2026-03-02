import { Inject } from '@nestjs/common';

export const REDIS_CLIENT = 'REDIS_CLIENT';

export function InjectRedis(): ParameterDecorator {
  return Inject(REDIS_CLIENT);
}
