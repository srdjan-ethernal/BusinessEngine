// The predicate is evaluated inside the caller's reservation transaction.
// All retained runs, including failures and superseded input versions, count.
export function projectBudgetGuard(ownerId,businessId,reservedTokens){
  return {
    sql:`NOT EXISTS(SELECT 1 FROM project_limits l CROSS JOIN (
      SELECT COALESCE(SUM(requests),0) AS requests,COALESCE(SUM(tokens),0) AS tokens FROM (
        SELECT requests,tokens+reserved_tokens AS tokens FROM pmf_runs WHERE owner_id=? AND business_id=?
        UNION ALL SELECT requests,input_tokens+output_tokens+reserved_tokens FROM project_pitches WHERE owner_id=? AND business_id=?
        UNION ALL SELECT requests,input_tokens+output_tokens+reserved_tokens FROM sales_ai_jobs WHERE owner_id=? AND business_id=?
        UNION ALL SELECT requests,input_tokens+output_tokens+reserved_tokens FROM crm_ai_jobs WHERE owner_id=? AND business_id=?
      )
    ) u WHERE l.owner_id=? AND l.business_id=? AND
      (l.request_limit IS NOT NULL AND u.requests+1>l.request_limit OR l.token_limit IS NOT NULL AND u.tokens+?>l.token_limit))`,
    args:[ownerId,businessId,ownerId,businessId,ownerId,businessId,ownerId,businessId,ownerId,businessId,reservedTokens]
  };
}

export function mediaBudgetGuard(ownerId,businessId,newRequest=true){
  return {sql:`NOT EXISTS(SELECT 1 FROM project_limits l WHERE l.owner_id=? AND l.business_id=? AND l.media_limit IS NOT NULL AND
    (SELECT COUNT(*) FROM marketing_media_jobs j JOIN marketing_campaigns c ON c.id=j.campaign_id WHERE c.owner_id=l.owner_id AND c.business_id=l.business_id)+${newRequest?1:0}>l.media_limit)`,args:[ownerId,businessId]};
}
