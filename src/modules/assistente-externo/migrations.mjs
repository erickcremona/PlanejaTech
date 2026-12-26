export const externalMigration=Object.freeze({version:11,sql:`
 CREATE TABLE external_config(singleton INTEGER PRIMARY KEY CHECK(singleton=1),revision INTEGER NOT NULL CHECK(revision>=1),enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),provider TEXT NOT NULL,model TEXT NOT NULL,budget_micros INTEGER NOT NULL CHECK(budget_micros>=0));
 CREATE TABLE external_credentials(provider TEXT PRIMARY KEY,ciphertext BLOB NOT NULL);
 CREATE TABLE external_ledger(operation_id TEXT PRIMARY KEY,request_hash TEXT NOT NULL UNIQUE,provider TEXT NOT NULL,model TEXT NOT NULL,price_version TEXT NOT NULL,month TEXT NOT NULL,segment TEXT NOT NULL,kind TEXT NOT NULL,topic TEXT NOT NULL,created_at TEXT NOT NULL,reserve_micros INTEGER NOT NULL CHECK(reserve_micros>0),status TEXT NOT NULL CHECK(status IN('pending','completed','uncertain')),estimated_micros INTEGER CHECK(estimated_micros>=0),input_tokens INTEGER,output_tokens INTEGER,result_text TEXT NOT NULL DEFAULT '',CHECK(estimated_micros IS NULL OR estimated_micros<=reserve_micros));
 CREATE INDEX external_ledger_month ON external_ledger(month,status);
 `});
export const modelCatalogMigration=Object.freeze({version:12,sql:`
 CREATE TABLE model_catalog_accounts(provider TEXT PRIMARY KEY,revision INTEGER NOT NULL,configured INTEGER NOT NULL CHECK(configured IN(0,1)),selected_model TEXT NOT NULL DEFAULT '',snapshot_json TEXT NOT NULL DEFAULT '[]',updated_at TEXT,status TEXT NOT NULL DEFAULT 'empty');
`});
// EC06 follows the EC05 v24 presentation schema. Never use v24 for IA.
export const creativeProposalMigration=Object.freeze({version:25,sql:`
 CREATE TABLE studio_ai_proposals(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES studio_projects(id),project_revision INTEGER NOT NULL,revision INTEGER NOT NULL CHECK(revision>=1),status TEXT NOT NULL CHECK(status IN('pending','uncertain','proposed','accepted','rejected','credits_exhausted')),request_hash TEXT NOT NULL UNIQUE,proposal_json TEXT,request_json TEXT NOT NULL,created_at TEXT NOT NULL,FOREIGN KEY(project_id,project_revision) REFERENCES studio_revisions(project_id,revision));
 CREATE INDEX studio_ai_project ON studio_ai_proposals(project_id,project_revision);
 `});
