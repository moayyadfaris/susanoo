# New user registration use case
1. User fill registration form [POST] /users (CreateUserHandler)
2. Server creates user entity
3. Server send confirm registration email with `emailConfirmToken` link
4. User click confirm registration link in email [GET] `supra.com/frontend-spa/confirm-registration?emailConfirmToken=tokenBody`
5. Server check `emailConfirmToken` and update user entity to `{ isConfirmedRegistration: true, emailConfirmToken: null }` (ConfirmRegistrationHandler)

# Change email use case
1. FE sends `{ newEmail: 'new_email@gmail.com' }` to [POST] api/v1/users/current/change-email (ChangeEmailHandler)
2. Server refuses an email address that already exists, stores `newEmail` and sends a code to the new address
3. User enters the code, FE sends `{ type: 'EMAIL', code }` to [POST] api/v1/users/current/confirm-otp (ConfirmOTPHandler)
4. Server replaces `email` with the address the code was sent to
5. [POST] api/v1/users/current/resend-otp sends a new code, [POST] api/v1/users/cancel-email-changing cancels the change

# Reset password use case
1. User press forgot/reset password
2. User types and send email [POST] api/users/send-reset-email (SendResetPasswordEmailHandler):
3. API validate and search email
4. API generate JWT(with user payload data) and send it to user email
5. User click reset password link founded in received email [GET] `supra.com/frontend-spa/reset-password?resetPasswordToken=tokenBody`
6. Front-end show reset password form
7. User types new password and send it with JWT taken from URL [POST] `api/users/reset-password` (ResetPasswordHandler)
8. API parses JWT and change user password by id founded in JWT
