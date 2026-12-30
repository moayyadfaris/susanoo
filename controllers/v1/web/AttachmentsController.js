const router = require('express').Router()

const handlers = require('handlers/v1/web/attachments')
const { BaseController } = require('controllers/BaseController')

class AttachmentsController extends BaseController {
  get router () {
    /**
     * @swagger
     * /web/attachments/uploads:
     *   post:
     *     security:
     *      - JWT: []
     *     tags:
     *      - Attachments
     *     summary: Start an upload
     *     description: >
     *       Returns a form POST that uploads the file directly to storage. Send every entry of
     *       `upload.fields` to `upload.url` as multipart/form-data, followed by the file as the
     *       last field, named `file`. Then complete the upload.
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
     *           required: [originalName, mimeType, size]
     *           properties:
     *             originalName:
     *               type: string
     *             mimeType:
     *               type: string
     *             size:
     *               type: integer
     *               description: Exact size in bytes
     *             category:
     *               type: string
     *               enum: [profile_image, document, image, video, audio, archive, other]
     *     responses:
     *       '200':
     *         description: attachmentId, upload (method, url, fields) and expiresAt
     *       '400':
     *         description: File type or size is not allowed
     */
    router.post('/attachments/uploads', this.handlerRunner(handlers.StartUploadHandler))

    /**
     * @swagger
     * /web/attachments/uploads/{id}/complete:
     *   post:
     *     security:
     *      - JWT: []
     *     tags:
     *      - Attachments
     *     summary: Complete an upload
     *     description: Checks the uploaded file. Only completed attachments can be used.
     *     produces:
     *       - application/json
     *     parameters:
     *       - name: id
     *         in: path
     *         required: true
     *         type: integer
     *         description: The attachmentId of the started upload
     *     responses:
     *       '200':
     *         description: The attachment, with links that work for one hour
     *       '404':
     *         description: Upload not found
     *       '409':
     *         description: Not uploaded yet, already completed, or changed while it was checked
     *       '422':
     *         description: The file is not what was declared, and was deleted
     */
    router.post('/attachments/uploads/:id/complete', this.handlerRunner(handlers.CompleteUploadHandler))

    return router
  }

  async init () {
    this.logger.debug(`{WEB} ${this.constructor.name} initialized...`)
  }
}

module.exports = { AttachmentsController }
