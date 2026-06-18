-- apps/api/src/adapters/cbs/flexcube/queries/getBalance.sql
SELECT
  ac.cust_ac_no        AS account_id,
  ac.ccy               AS currency,
  ac.ac_avl_bal        AS available_balance,
  ac.ac_bal            AS current_balance
FROM sttm_account ac
WHERE ac.cust_ac_no = :accountId
  AND ac.record_stat = 'O'
  AND ROWNUM = 1
