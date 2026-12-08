// Gemini credentials are opaque: authorization keys may start AQ. and can be
// much longer than legacy AIza keys. Google verifies validity, not a prefix.
export function normalizeGeminiKey(value){
  if(typeof value!=='string')return null;
  const trim=text=>text.replace(/^[ \t\r\n\v\f]+|[ \t\r\n\v\f]+$/g,'');
  let key=trim(value);
  if((key.startsWith('"')&&key.endsWith('"'))||(key.startsWith("'")&&key.endsWith("'")))key=trim(key.slice(1,-1));
  if(/^(?:GEMINI_API_KEY|GOOGLE_API_KEY|OPENAI_API_KEY|TAVILY_API_KEY|apiKey)=/i.test(key))return null;
  return /^[A-Za-z0-9._~+/=-]{20,4096}$/.test(key)?key:null;
}
