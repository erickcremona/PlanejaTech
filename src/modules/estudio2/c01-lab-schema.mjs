// DISPOSABLE ONLY: hypothetical NEXT, not official migration.
const MAX=Number.MAX_SAFE_INTEGER;
const uuidCheck=x=>`length(${x})=36 AND substr(${x},9,1)='-' AND substr(${x},14,1)='-' AND substr(${x},19,1)='-' AND substr(${x},24,1)='-' AND length(replace(${x},'-',''))=32 AND replace(${x},'-','') NOT GLOB '*[^0-9a-f]*' AND substr(${x},15,1)='4' AND substr(${x},20,1) GLOB '[89ab]'`;
const hashCheck=x=>`length(${x})=64 AND ${x} NOT GLOB '*[^0-9a-f]*'`;
const gen=x=>`typeof(${x})='integer' AND ${x} BETWEEN 0 AND ${MAX}`;
export const C01_LAB_SCHEMA=`
CREATE TABLE studio_presentation_intents(id TEXT PRIMARY KEY CHECK(${uuidCheck('id')}),project_id TEXT NOT NULL CHECK(${uuidCheck('project_id')}),revision INTEGER NOT NULL CHECK(${gen('revision')} AND revision>0),generation INTEGER NOT NULL UNIQUE CHECK(${gen('generation')}),format TEXT NOT NULL CHECK(format='pptx'),reader_profile TEXT NOT NULL CHECK(reader_profile IN('libreoffice-compatible','standard')),video_omission INTEGER CHECK(video_omission IN(0,1)),omit_per_slide_audio_confirmed INTEGER CHECK(omit_per_slide_audio_confirmed IN(0,1)),choice_sha256 TEXT NOT NULL CHECK(${hashCheck('choice_sha256')}),snapshot_sha256 TEXT NOT NULL CHECK(${hashCheck('snapshot_sha256')}),status TEXT NOT NULL CHECK(status IN('reserved','ready','closed')),export_id TEXT UNIQUE CHECK(export_id IS NULL OR (${uuidCheck('export_id')})),CHECK((status='reserved' AND export_id IS NULL) OR (status='ready' AND export_id IS NOT NULL) OR status='closed'),FOREIGN KEY(project_id,revision) REFERENCES studio_revisions,FOREIGN KEY(export_id) REFERENCES studio_presentation_exports);
CREATE UNIQUE INDEX one_active_intent ON studio_presentation_intents((1)) WHERE status!='closed';
CREATE TABLE studio_presentation_slot(singleton INTEGER PRIMARY KEY CHECK(singleton=1),generation INTEGER NOT NULL CHECK(${gen('generation')}),active_intent_id TEXT UNIQUE CHECK(active_intent_id IS NULL OR (${uuidCheck('active_intent_id')})),FOREIGN KEY(active_intent_id) REFERENCES studio_presentation_intents);
INSERT INTO studio_presentation_slot VALUES(1,0,NULL);
`;
