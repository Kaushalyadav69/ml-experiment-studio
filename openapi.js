const ref = name => ({$ref:'#/components/schemas/'+name});
const response = description => ({description});
const body = schema => ({required:true,content:{'application/json':{schema}}});
const operation = (summary,scope,extra={}) => ({summary,description:'Required scope: '+scope+'. Workspace logins may access their own records.',
  security:[{workspaceBasic:[]},{apiKey:[]},{sessionCookie:[]}],responses:{'200':response('Success'),'201':response('Created'),
    '400':response('Invalid input'),'401':response('Authentication required'),'403':response('Insufficient access'),
    '404':response('Record not found'),'409':response('Record changed or cannot be deleted'),'428':response('Version required'),
    '413':response('Request too large'),'429':response('Rate limit reached'),'503':response('Service unavailable')},...extra});
const id = {name:'id',in:'path',required:true,schema:{type:'string'}};
const string = {type:'string'};
const paths = {
  '/api/session':{post:operation('Sign in and receive an HttpOnly session cookie','public',{security:[],
    requestBody:body({type:'object',required:['email','password'],properties:{email:{type:'string',format:'email'},password:{type:'string',writeOnly:true}}})})},
  '/api/session/register':{post:operation('Create an isolated user workspace','public',{security:[],
    requestBody:body({type:'object',required:['email','password'],properties:{email:{type:'string',format:'email'},password:{type:'string',minLength:10,maxLength:256,writeOnly:true}}})})},
  '/api/session/logout':{post:operation('Clear the workspace session cookie','workspace login')},
  '/api/health':{get:operation('Check database connectivity','read')},
  '/api/projects':{get:operation('List your projects','read'),post:operation('Create project','write',{requestBody:body(ref('Project'))})},
  '/api/projects/{id}':{parameters:[id],get:operation('Read project','read'),put:operation('Update project','write',{requestBody:body(ref('Project'))}),delete:operation('Delete an empty project','write')},
  '/api/projects/organize-unassigned':{post:operation('Group unassigned experiments','write')},
  '/api/experiments':{get:operation('List experiments','read',{parameters:['q','model','projectId'].map(name=>({name,in:'query',schema:string}))}),
    post:operation('Create experiment','write',{requestBody:body(ref('Experiment'))})},
  '/api/experiments/{id}':{parameters:[id],get:operation('Read experiment','read'),put:operation('Update experiment','write',{requestBody:body(ref('Experiment'))}),delete:operation('Delete experiment','write')},
  '/api/experiments/{id}/document':{parameters:[id],post:operation('Generate and save a Gemini report','write + ai')},
  '/api/experiments/{id}/pdf':{parameters:[id],get:operation('Download experiment PDF','read')},
  '/api/comparisons':{get:operation('List comparison reports','read')},
  '/api/comparisons/document':{post:operation('Create a comparison from 2–10 runs','write',{requestBody:body(ref('RunIds'))})},
  '/api/comparisons/suggestions':{post:operation('Generate suggestions','write + ai',{requestBody:body(ref('RunIds'))})},
  '/api/comparisons/{id}':{parameters:[id],get:operation('Read comparison','read'),delete:operation('Delete comparison','write')},
  '/api/comparisons/{id}/pdf':{parameters:[id],get:operation('Download comparison PDF','read')},
  '/api/keys':{get:operation('List your API keys','workspace login only'),post:operation('Create a scoped API key, shown once','workspace login only',
    {requestBody:body({type:'object',required:['label','scopes'],properties:{label:string,scopes:{type:'array',items:{type:'string',enum:['read','write','ai']}}}})})},
  '/api/keys/{id}':{parameters:[id],delete:operation('Revoke your API key','workspace login only')},
  '/api/users':{post:operation('Create a workspace user','administrator login only',{requestBody:body({type:'object',required:['email','password'],properties:{email:{type:'string',format:'email'},password:{type:'string',minLength:10,maxLength:256,writeOnly:true}}})})}
};
export const openapi = {openapi:'3.1.0',info:{title:'Experiment Studio API',version:'2.0.0',
  description:'Use HTTP Basic with a workspace account, or Authorization: Bearer <key> for scoped external access.'},
  servers:[{url:'/'}],paths,components:{securitySchemes:{workspaceBasic:{type:'http',scheme:'basic'},apiKey:{type:'http',scheme:'bearer'},sessionCookie:{type:'apiKey',in:'cookie',name:'__Host-studio_session'}},
    schemas:{
      Project:{type:'object',required:['name'],properties:{name:string,description:string,version:string}},
      Experiment:{type:'object',required:['name','model','dataset'],properties:{name:string,model:string,dataset:string,
        projectId:{type:['string','null']},features:{type:'array',items:string},evaluation:string,
        parameters:{type:'object'},metrics:{type:'object',additionalProperties:{type:'number'}},notes:string,version:string}},
      RunIds:{type:'object',required:['ids'],properties:{ids:{type:'array',minItems:2,maxItems:10,uniqueItems:true,items:string}}}
    }}};
const escape = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function docsPage() {
  const rows=Object.entries(paths).flatMap(([path,methods])=>Object.entries(methods)
    .filter(([method])=>method!=='parameters').map(([method,op])=>'<tr><td>'+escape(method.toUpperCase())+'</td><td><code>'+escape(path)+'</code></td><td>'+escape(op.summary)+'</td><td>'+escape(op.description)+'</td></tr>')).join('');
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>Experiment Studio API</title>'+
    '<body><main><h1>Experiment Studio API</h1><p><a href="/">Workspace</a> · <a href="/api/openapi.json">OpenAPI specification</a></p>'+
    '<p>Sign in to the workspace, create a scoped key using POST /api/keys, then send it in the Authorization: Bearer header. Keys are shown once.</p>'+
    '<h2>Example request</h2><pre>curl -H "Authorization: Bearer YOUR_KEY" https://YOUR_HOST/api/experiments</pre>'+
    '<h2>Endpoints</h2><table border="1" cellpadding="6"><thead><tr><th>Method</th><th>Path</th><th>Purpose</th><th>Access</th></tr></thead><tbody>'+rows+
    '</tbody></table><h2>Errors</h2><p>Errors return JSON with an error message. Check 401 for credentials, 403 for scopes, 409 for conflicts, 429 for limits and 503 for unavailable services.</p></main></body></html>';
}
