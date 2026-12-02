import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthenticationChannel } from './authentication-channel';
import { ApplicationUrls } from '../api/application-urls';

const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const credentialRoutes = new Set([
  '/api/auth/login',
  '/api/auth/setup',
  '/api/auth/password',
]);
const expectedCredentialCodes = new Set(['invalid_credentials', 'setup_failed']);

export const authenticationInterceptor: HttpInterceptorFn = (request, next) => {
  const route = inject(ApplicationUrls).apiRoute(request.url);
  if (route === null) {
    return next(request);
  }

  const channel = inject(AuthenticationChannel);
  const token = channel.token();
  const authenticatedRequest = request.clone({
    withCredentials: true,
    ...(token && unsafeMethods.has(request.method.toUpperCase())
      ? { setHeaders: { 'X-ReachCommander-CSRF': token } }
      : {}),
  });

  return next(authenticatedRequest).pipe(
    catchError((error: unknown) => {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        !isExpectedCredentialFailure(route, error)
      ) {
        channel.notifyUnauthorized();
      }

      return throwError(() => error);
    }),
  );
};

function isExpectedCredentialFailure(path: string, error: HttpErrorResponse): boolean {
  return (
    credentialRoutes.has(path) &&
    typeof error.error === 'object' &&
    error.error !== null &&
    'code' in error.error &&
    typeof error.error.code === 'string' &&
    expectedCredentialCodes.has(error.error.code)
  );
}
