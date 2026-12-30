const router = require('express').Router()
const handlers = require('handlers/v1/web/users')
const { BaseController } = require('controllers/BaseController')

class UsersController extends BaseController {
  get router () {
    /**
     * @swagger
     * /web/users/current:
     *   get:
     *     tags:
     *      - Users
     *     name: current
     *     summary: get logging user details
     *     produces:
     *       - application/json
     *     consumes:
     *       - application/json
     *     security:
     *        - JWT: []
     *     responses:
     *       '200':
     *         description: User found and logged in successfully
     *         schema:
     *               type: object
     *               properties:
     *                 success:
     *                   type: boolean
     *                 data:
     *                   type: object
     *                   properties:
     *                     name:
     *                      type: string
     *                     role:
     *                      type: string
     *                     email:
     *                      type: string
     *                     mobileNumber:
     *                      type: string
     *                     newEmail:
     *                      type: string
     *                     location:
     *                      type: string
     *                     isVerified:
     *                      type: string
     *                     isConfirmedRegistration:
     *                      type: string
     *                     createdAt:
     *                      type: string
     *                     updatedAt:
     *                      type: string
     *       '400':
     *         description: Bad request
     */
    router.get('/users/dashboard', this.handlerRunner(handlers.ListDashboardUsersHandler))
    router.get('/users/current', this.handlerRunner(handlers.GetCurrentUserHandler))
    /**
     * @swagger
     * /users:
     *   get:
     *     security:
     *      - JWT: []
     *     tags:
     *      - Users
     *     summary: list of users
     *     produces:
     *       - application/json
     *     consumes:
     *       - application/json
     *     parameters:
     *       - in: query
     *         name: term
     *         schema:
     *          type: string
     *       - in: query
     *         name: interests
     *         schema:
     *          type: string
     *       - in: query
     *         name: page
     *         schema:
     *          type: number
     *       - in: query
     *         name: orderByDirection
     *         schema:
     *          type: string
     *          enum: [desc, asc]
     *     responses:
     *       '200':
     *         description: storyStatus has been created
     *         content:
     *         schema:
     *               type: object
     *               properties:
     *                 success:
     *                   type: boolean
     *                 data:
     *                   type: object
     *                   properties:
     *                     title:
     *                      type: string
     *                     details:
     *                      type: string
     *                     id:
     *                      type: string
     *                     countryId:
     *                      type: string
     *                     tags:
     *                      type: array
     *                      items:
     *                        $ref: '#/definitions/Tag'
     *       '400':
     *         description: Bad request
     *       '409':
     *         description: duplicate data
     */
    router.get('/users', this.handlerRunner(handlers.ListUsersHandler))
    /**
     * @swagger
     * /users/{id}:
     *   get:
     *     security:
     *      - JWT: []
     *     tags:
     *      - Users
     *     summary: list of users
     *     produces:
     *       - application/json
     *     consumes:
     *       - application/json
     *     responses:
     *       '200':
     *         description: User Details
     *         content:
     *         schema:
     *       '400':
     *         description: Bad request
     *       '409':
     *         description: duplicate data
     */
    router.get('/users/:id', this.handlerRunner(handlers.GetUserByIdHandler))
    /**
     * @swagger
     * /web/users/current/password:
     *   put:
     *     security:
     *      - JWT: []
     *     tags:
     *      - Users
     *     summary: Change User Password.
     *     produces:
     *       - application/json
     *     consumes:
     *       - application/json
     *     parameters:
     *       - name: body
     *         in: body
     *         schema:
     *           type: object
     *           properties:
     *             oldPassword:
     *               type: string
     *             newPassword:
     *               type: string
     *     responses:
     *       '200':
     *         description: Password changed.
     *         content:
     *         schema:
     *               type: object
     *               properties:
     *                 success:
     *                   type: boolean
     *                 message:
     *                   type: string
     *       '400':
     *         description: Bad request
     *       '404':
     *          description: user not found
     *
     */
    router.put('/users/current/password', this.handlerRunner(handlers.ChangePasswordHandler))
    /**
     * @swagger
     * /web/users/current/profile-image:
     *   post:
     *     security:
     *      - JWT: []
     *     tags:
     *      - Users
     *     summary: Set the profile image
     *     description: Uses a completed upload of the current user. The previous profile image is deleted.
     *     consumes:
     *       - application/json
     *     produces:
     *       - application/json
     *     parameters:
     *       - name: body
     *         in: body
     *         required: true
     *         schema:
     *           type: object
     *           required: [attachmentId]
     *           properties:
     *             attachmentId:
     *               type: integer
     *     responses:
     *       '200':
     *         description: The profile image
     *       '400':
     *         description: Not a completed image upload of the current user
     */
    router.post('/users/current/profile-image', this.handlerRunner(handlers.UploadProfileImageHandler))
    /**
     * @swagger
     * /web/users/current:
     *   patch:
     *     security:
     *      - JWT: []
     *     tags:
     *      - Users
     *     summary: Update User info.
     *     produces:
     *       - application/json
     *     consumes:
     *       - application/json
     *     parameters:
     *       - name: body
     *         in: body
     *         schema:
     *           type: object
     *           properties:
     *             name:
     *               type: string
     *             bio:
     *               type: string
     *             countryId:
     *               type: string
     *             facebookHandle:
     *               type: string
     *             twitterHandle:
     *               type: string
     *     responses:
     *       '200':
     *         description: user updated successfully.
     *       '400':
     *         description: Bad request
     *       '404':
     *          description: user not found
     *
     */
    router.patch('/users/current', this.handlerRunner(handlers.UpdateUserHandler))
    router.post('/users', this.handlerRunner(handlers.CreateUserHandler))
    router.post('/users/send-reset-password-token', this.handlerRunner(handlers.SendResetPasswordTokenHandler))
    router.post('/users/reset-password', this.handlerRunner(handlers.ResetPasswordHandler))
    router.post('/users/confirm-reset-password', this.handlerRunner(handlers.ConfirmResetPasswordTokenHandler))
    router.post('/users/confirm-email-by-code', this.handlerRunner(handlers.ConfirmEmailByCodeHandler))
    router.post('/users/confirm-email-by-token', this.handlerRunner(handlers.ConfirmEmailByTokenHandler))

    return router
  }

  async init () {
    this.logger.debug(`{WEB} ${this.constructor.name} initialized...`)
  }
}

module.exports = { UsersController }

