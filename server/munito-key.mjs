// Credentials are opaque. Munito verifies the key; local validation only keeps
// whitespace, shell assignments and control characters out of server settings.
export function normalizeMunitoKey(value){
  if(typeof value!=='string')return null;
  const trim=text=>text.replace(/^[ \t\r\n\v\f]+|[ \t\r\n\v\f]+$/g,'');
  let key=trim(value);
  if((key.startsWith('"')&&key.endsWith('"'))||(key.startsWith("'")&&key.endsWith("'")))key=trim(key.slice(1,-1));
  if(/^(?:MUNITO_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|OPENAI_API_KEY|TAVILY_API_KEY|apiKey)=/i.test(key))return null;
  return /^[A-Za-z0-9._~+/=-]{20,4096}$/.test(key)?key:null;
}

export function validMunitoModel(value){
  return typeof value==='string'&&value.length<=160&&!/^(?:sk-|AIza|AQ[._-]|tvly-|munitoai_)/i.test(value)&&/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)?(?:@eu-provider)?$/.test(value);
}
