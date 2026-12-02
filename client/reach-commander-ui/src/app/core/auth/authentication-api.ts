import { ApplicationUrls } from '../api/application-urls';
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AuthenticationSessionDto,
  ChangePasswordCommand,
  LoginCommand,
  SetupCommand,
} from './authentication.models';

@Injectable({ providedIn: 'root' })
export class AuthenticationApi {
  private readonly apiBase = inject(ApplicationUrls).apiBase;

  constructor(private readonly http: HttpClient) {}

  getSession(): Promise<AuthenticationSessionDto> {
    return firstValueFrom(this.http.get<AuthenticationSessionDto>(`${this.apiBase}/auth/session`));
  }

  async getAntiforgeryToken(): Promise<string> {
    const response = await firstValueFrom(
      this.http.get<AntiforgeryTokenResponse>(`${this.apiBase}/auth/antiforgery`),
    );
    return response.requestToken;
  }

  setup(command: SetupCommand): Promise<AuthenticationSessionDto> {
    return firstValueFrom(
      this.http.post<AuthenticationSessionDto>(`${this.apiBase}/auth/setup`, command),
    );
  }

  login(command: LoginCommand): Promise<AuthenticationSessionDto> {
    return firstValueFrom(
      this.http.post<AuthenticationSessionDto>(`${this.apiBase}/auth/login`, command),
    );
  }

  logout(): Promise<void> {
    return firstValueFrom(this.http.post<void>(`${this.apiBase}/auth/logout`, null));
  }

  changePassword(command: ChangePasswordCommand): Promise<AuthenticationSessionDto> {
    return firstValueFrom(
      this.http.post<AuthenticationSessionDto>(`${this.apiBase}/auth/password`, command),
    );
  }
}

interface AntiforgeryTokenResponse {
  readonly requestToken: string;
}
