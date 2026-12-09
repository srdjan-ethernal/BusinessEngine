import {validateSchema} from './openai-client.mjs';

// Collect independent failures instead of repairing only the first one. Never
// include generated values in diagnostics sent back as correction instructions.
export function schemaIssues(value,schema){
  const issues=[];
  function visit(value,schema,path){
    if(issues.length>=40)return;
    const shallow=schema.type==='object'?{...schema,properties:Object.fromEntries(Object.keys(schema.properties||{}).map(key=>[key,{}]))}:schema.type==='array'?{...schema,items:{}}:schema;
    try{validateSchema(value,shallow,path);}catch(error){
      if(error?.code!=='validation')throw error;
      const requirements=Object.fromEntries(['minItems','maxItems','minLength','maxLength','minimum','maximum'].filter(key=>schema[key]!==undefined).map(key=>[key,schema[key]]));
      issues.push({path,message:error.message,...(Object.keys(requirements).length?{requirements}:{}),...(Array.isArray(value)?{actualItems:value.length}:{})});
    }
    if(schema.type==='object'&&value&&typeof value==='object'&&!Array.isArray(value)){
      for(const [key,child] of Object.entries(schema.properties||{}))if(Object.hasOwn(value,key))visit(value[key],child,`${path}.${key}`);
    }else if(schema.type==='array'&&Array.isArray(value)){
      // Responses are already size-limited. Bound traversal of an oversized
      // array to the supported count; the parent issue reports its full length.
      for(let index=0;index<Math.min(value.length,schema.maxItems??100,100);index++)visit(value[index],schema.items,`${path}[${index}]`);
    }
  }
  visit(value,schema,'$');return issues;
}
