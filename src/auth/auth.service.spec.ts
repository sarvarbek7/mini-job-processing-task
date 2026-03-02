import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { UsersService } from '../users/users.service.js';
import * as bcrypt from 'bcrypt';

describe('AuthService', () => {
  let authService: AuthService;
  let usersService: Partial<UsersService>;
  let jwtService: Partial<JwtService>;
  let configService: Partial<ConfigService>;

  beforeEach(async () => {
    usersService = {
      findByEmail: jest.fn(),
      create: jest.fn(),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('test-jwt-token'),
    };

    configService = {
      get: jest.fn().mockReturnValue('30m'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    it('should register a new user and return a JWT', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (usersService.create as jest.Mock).mockResolvedValue({
        id: 'user-uuid',
        email: 'test@example.com',
        role: 'USER',
      });

      const result = await authService.register({
        email: 'test@example.com',
        password: 'password123',
      });

      expect(result.accessToken).toBe('test-jwt-token');
      expect(result.expiresInSeconds).toBe(1800);
      expect(usersService.create).toHaveBeenCalled();
    });

    it('should throw ConflictException if email exists', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue({
        id: 'existing-uuid',
        email: 'test@example.com',
      });

      await expect(
        authService.register({ email: 'test@example.com', password: 'pass' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should return JWT for valid credentials', async () => {
      const hash = await bcrypt.hash('password123', 10);
      (usersService.findByEmail as jest.Mock).mockResolvedValue({
        id: 'user-uuid',
        email: 'test@example.com',
        password_hash: hash,
        role: 'USER',
        is_active: true,
      });

      const result = await authService.login({
        email: 'test@example.com',
        password: 'password123',
      });

      expect(result.accessToken).toBe('test-jwt-token');
    });

    it('should throw UnauthorizedException for invalid password', async () => {
      const hash = await bcrypt.hash('correct-pass', 10);
      (usersService.findByEmail as jest.Mock).mockResolvedValue({
        id: 'user-uuid',
        email: 'test@example.com',
        password_hash: hash,
        role: 'USER',
        is_active: true,
      });

      await expect(
        authService.login({ email: 'test@example.com', password: 'wrong-pass' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException for non-existent user', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);

      await expect(
        authService.login({ email: 'nope@example.com', password: 'pass' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });
});
