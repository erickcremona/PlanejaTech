export const assistantMigration=Object.freeze({version:10,sql:`
 CREATE TABLE assistant_config(singleton INTEGER PRIMARY KEY CHECK(singleton=1),revision INTEGER NOT NULL CHECK(revision>=1),enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),provider TEXT NOT NULL,model TEXT NOT NULL,limit_cents INTEGER NOT NULL CHECK(limit_cents>=0),connected INTEGER NOT NULL CHECK(connected IN (0,1)));
 CREATE TABLE assistant_ledger(operation_id TEXT PRIMARY KEY,provider TEXT NOT NULL,model TEXT NOT NULL,segment TEXT NOT NULL,kind TEXT NOT NULL,charge_cents INTEGER NOT NULL CHECK(charge_cents>=0));
 `});
