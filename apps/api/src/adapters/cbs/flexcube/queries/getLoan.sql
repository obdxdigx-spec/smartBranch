-- apps/api/src/adapters/cbs/flexcube/queries/getLoan.sql
SELECT
  cl.account_number      AS loan_number,
  cl.amount_financed - cl.total_principal_paid AS outstanding_balance,
  cl.emi_amount          AS emi_amount,
  cl.next_due_date       AS next_due_date,
  cl.ccy                 AS currency
FROM cltb_account_master cl
WHERE cl.cust_ac_no = :accountId
  AND cl.record_stat = 'O'
  AND ROWNUM = 1
