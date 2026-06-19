-- apps/api/src/adapters/cbs/flexcube/queries/getFD.sql
SELECT
  td.deposit_account_no  AS fd_number,
  td.principal_amount    AS principal_amount,
  td.interest_rate       AS interest_rate,
  td.maturity_date       AS maturity_date,
  td.maturity_amount     AS maturity_amount,
  td.ccy                 AS currency
FROM icvw_td_account td
WHERE td.cust_ac_no = :accountId
  AND td.record_stat = 'O'
ORDER BY td.maturity_date ASC
