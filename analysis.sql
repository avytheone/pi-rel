-- Run with DuckDB in the unpacked package. The files cover both rounds.
CREATE OR REPLACE VIEW trials AS FROM read_csv_auto('results/runs.csv');
CREATE OR REPLACE VIEW metered AS FROM read_json_auto('results/usage.jsonl');
CREATE OR REPLACE VIEW complete AS
  SELECT * FROM trials WHERE usable
  QUALIFY count(DISTINCT arm) OVER (PARTITION BY tag) = 3;

SELECT arm,count(*) AS n,countif(verified) AS passed,sum(requests) AS requests,
       sum(tools) AS tool_calls,sum(errors) AS call_errors,
       sum(input) AS input_tokens,sum(cached) AS cached_input,sum(output) AS output_tokens,
       round(sum(rub),2) AS rubles,round(median(rub),2) AS median_cost
FROM complete GROUP BY arm;

WITH paired AS (
  SELECT a."case",a.arm,a.rub AS alternative,q.rub AS sql_cost,
         a.verified AND q.verified AS both_pass
  FROM complete a JOIN complete q USING (tag)
  WHERE a.arm!='sql' AND q.arm='sql'
)
SELECT arm,count(*) AS pairs,countif(sql_cost<alternative) AS cheaper_sql,
       round(median(alternative-sql_cost),2) AS median_saved_rub,
       round(100*(1-sum(sql_cost)/sum(alternative)),2) AS saved_pct
FROM paired WHERE both_pass GROUP BY arm;

-- Sensitivity to very long generations. Exclude the whole task across all arms.
WITH flagged AS (
 SELECT DISTINCT t.tag FROM trials t JOIN metered m
 ON m.job=t."case"||'-'||t.arm AND t.batch=m.batch
 WHERE t.usable AND m.output>=1000
)
SELECT arm,count(*) AS n,round(sum(rub),2) AS rubles
FROM complete ANTI JOIN flagged USING (tag) GROUP BY arm;
