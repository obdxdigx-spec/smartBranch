import { Router, Request, Response, NextFunction } from 'express'
import { authMiddleware } from '../../shared/middleware/auth.middleware'
import { bankingService } from './banking.service'
import { AppError } from '../../shared/errors'

export const bankingRouter = Router()
bankingRouter.use(authMiddleware)

bankingRouter.get('/accounts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    const accounts = await bankingService.getAccounts(customerId)
    res.json(accounts)
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/balance', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    const result = await bankingService.getBalance(customerId, req.params.id)
    res.json(result)
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/statement', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { from, to } = req.query
    if (typeof from !== 'string' || typeof to !== 'string') throw new AppError(400, 'from and to date params required', 'VALIDATION_ERROR')
    const customerId = (req as any).customerId
    const txns = await bankingService.getStatement(customerId, {
      accountId: req.params.id,
      from: String(from),
      to: String(to),
    })
    res.json(txns)
  } catch (err) { next(err) }
})
