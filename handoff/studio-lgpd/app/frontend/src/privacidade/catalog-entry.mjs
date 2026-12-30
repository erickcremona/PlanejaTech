// The exclusive diagnostic catalog is not a substitute for the full profile
// workflow. A current terms receipt alone never authorizes opening it.
export function catalogEntryState({catalogOnly,csrf,privacy}){
 if(!catalogOnly||!csrf||privacy?.status!=='accepted')return 'normal';
 return privacy.existingProfile===true&&!Object.hasOwn(privacy,'invalidProfileRevision')?'open':'profile_blocked';
}
