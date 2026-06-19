import { Router, Request, Response, NextFunction } from 'express'
import { authMiddleware } from '../../shared/middleware/auth.middleware'
import { bankingService } from './banking.service'
import { generateStatementPdf } from './pdf.service'
import { createAdapter } from '../../adapters/cbs/adapter.factory'
import { config } from '../../config'
import { AppError } from '../../shared/errors'

export const bankingRouter = Router()
bankingRouter.use(authMiddleware)

bankingRouter.get('/accounts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getAccounts(customerId))
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/balance', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getBalance(customerId, req.params.id))
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/statement', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { from, to, format } = req.query
    if (typeof from !== 'string' || typeof to !== 'string') throw new AppError(400, 'from and to date params required', 'VALIDATION_ERROR')
    const customerId = (req as any).customerId
    const txns = await bankingService.getStatement(customerId, { accountId: req.params.id, from, to })
    if (format === 'pdf') {
      const account = await createAdapter().getAccountDetails(req.params.id)
      const pdf = await generateStatementPdf(account, txns, from, to, config.bankName)
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="statement-${from}-${to}.pdf"`)
      res.send(pdf)
      return
    }
    res.json(txns)
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/fd', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getFDSummary(customerId, req.params.id))
  } catch (err) { next(err) }
})

bankingRouter.get('/accounts/:id/loan', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const customerId = (req as any).customerId
    res.json(await bankingService.getLoanSummary(customerId, req.params.id))
  } catch (err) { next(err) }
})
