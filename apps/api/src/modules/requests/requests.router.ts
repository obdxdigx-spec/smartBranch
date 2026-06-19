import { Router, Request, Response, NextFunction } from 'express'
import { authMiddleware } from '../../shared/middleware/auth.middleware'
import { requestsService, OperationType } from './requests.service'
import { AppError } from '../../shared/errors'

export const requestsRouter = Router()
requestsRouter.use(authMiddleware)

function makeHandler(operationType: OperationType, requiredFields: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const customerId = (req as any).customerId
      const { accountId, ...data } = req.body ?? {}
      if (!accountId || typeof accountId !== 'string') throw new AppError(400, 'accountId is required', 'VALIDATION_ERROR')
      for (const f of requiredFields) {
        if (data[f] === undefined || data[f] === null || data[f] === '') {
          throw new AppError(400, `${f} is required`, 'VALIDATION_ERROR')
        }
      }
      const result = await requestsService.createRequest({ customerId, accountId, operationType, data, channel: 'api' })
      res.status(201).json(result)
    } catch (err) { next(err) }
  }
}

requestsRouter.post('/withdrawal', makeHandler('withdrawal', ['amount', 'branch', 'slot']))
requestsRouter.post('/chequebook', makeHandler('chequebook', ['accountType', 'leaves', 'delivery']))
requestsRouter.post('/dd', makeHandler('dd', ['amount', 'payee', 'branch']))
requestsRouter.post('/stop-cheque', makeHandler('stop_cheque', ['chequeNumber', 'reason']))

requestsRouter.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await requestsService.getRequest(customerId, req.params.id))
  } catch (err) { next(err) }
})
