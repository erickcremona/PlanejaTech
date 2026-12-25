// Exact fixture identity: in DocumentsUI grid the card has a content-desc
// with size and date, whereas list rows expose the filename as text.
// Never match the separate "Preview the file ..." affordance.
export const artFileMatch=/<node[^>]*(?:text="arte-ficticia-qa(?:\.png)?"|content-desc="arte-ficticia-qa(?:\.png)?(?:, [^"]*)?")[^>]*>/i;
