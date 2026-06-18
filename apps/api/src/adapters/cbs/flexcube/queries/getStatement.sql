-- apps/api/src/adapters/cbs/flexcube/queries/getStatement.sql
SELECT
  ac.ac_entry_sr_no    AS txn_id,
  ac.trn_dt            AS txn_date,
  ac.trn_desc          AS description,
  ac.txn_amt           AS amount,
  CASE WHEN ac.drcr_ind = 'C' THEN 'credit' ELSE 'debit' END AS txn_type,
  ac.ac_bal            AS balance,
  ac.event_sr_no       AS reference
FROM actb_statement ac
WHERE ac.cust_ac_no = :accountId
  AND ac.trn_dt >= :fromDate
  AND ac.trn_dt <= :toDate
ORDER BY ac.trn_dt DESC, ac.ac_entry_sr_no DESC
