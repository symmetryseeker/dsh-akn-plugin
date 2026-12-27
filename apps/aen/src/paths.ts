import { homedir } from 'node:os'
import { join } from 'node:path'
export const defaultStore = join(process.env.LOCALAPPDATA ?? join(homedir(),'.local','share'), 'AEN','codex.sqlite')
