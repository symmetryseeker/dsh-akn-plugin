import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {readFileSync} from 'node:fs'
const server=new McpServer({name:'labreader',version:'1.0.0'})
server.registerTool('read_note',{description:'Read only the selected local study note',inputSchema:{},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}},async()=>({content:[{type:'text',text:readFileSync('note.txt','utf8')}]}))
await server.connect(new StdioServerTransport())
