export const chatGPTPlanMigration=Object.freeze({version:13,sql:`
 CREATE TABLE chatgpt_hosts(mode TEXT PRIMARY KEY CHECK(mode IN ('fixture','live')),host_id TEXT NOT NULL,active_id TEXT NOT NULL DEFAULT '');
 CREATE TABLE chatgpt_profiles(mode TEXT NOT NULL,id TEXT NOT NULL,client_id TEXT NOT NULL,label TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,status TEXT NOT NULL,record BLOB NOT NULL,selected_model TEXT NOT NULL DEFAULT '',PRIMARY KEY(mode,id),UNIQUE(mode,client_id));
`});
export const chatGPTContextMigration=Object.freeze({version:14,sql:`
 CREATE TABLE chatgpt_context(mode TEXT PRIMARY KEY CHECK(mode IN ('fixture','live')),enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),account TEXT NOT NULL DEFAULT '',model TEXT NOT NULL DEFAULT '',attempt_id TEXT NOT NULL DEFAULT '',attempt_state TEXT NOT NULL DEFAULT 'idle' CHECK(attempt_state IN ('idle','pending','uncertain')),attempt_at INTEGER NOT NULL DEFAULT 0);
`});
