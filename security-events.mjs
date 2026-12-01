// No credentials, request bodies, IP addresses or resident data in event logs.
export function securityEvent(event,status){console.warn(JSON.stringify({type:'security_event',event,status,time:new Date().toISOString()}));}
