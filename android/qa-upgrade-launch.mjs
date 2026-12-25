// A launcher retry is permitted only for an observed infrastructure state,
// never when the release APK has crashed or is still in its own window.
export function shouldRetryLaunch(xml,crashLog,pkg){
 return xml.includes('package="com.google.android.apps.nexuslauncher"')
  && !xml.includes('package="'+pkg+'"')
  && !crashLog.includes('Process: '+pkg+',');
}
