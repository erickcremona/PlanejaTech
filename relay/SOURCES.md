# Refined classification references and limits (public documentation only)
The prior disposable R5 before-inventory.tsv observed APT/libapt-pkg6.0t64
2.8.4ubuntu0.1. The official Noble-updates package page identifies this version:
https://packages.ubuntu.com/noble-updates/apt

Official Noble manual indexed excerpts (public sources):
- https://manpages.ubuntu.com/manpages/noble/man5/apt.conf.5.html — binary-specific configuration exists; FTP host-specific proxy configuration and DIRECT sentinel documented.
- https://manpages.ubuntu.com/manpages/noble/man1/apt-transport-http.1.html — Acquire::http::Proxy and host-specific proxy, and Proxy-Auto-Detect command; DIRECT sentinel. Host-specific settings can override auto-detection.
- https://manpages.ubuntu.com/manpages/noble/man1/apt-transport-https.1.html — HTTPS options correspond to HTTP and may inherit HTTP defaults.
Direct fetching of the full manpages and packages source page via the public
research tool failed; exact Ubuntu version source retrieval through Launchpad
blocked. Do not infer a harmless nontransport option from these partial
references. The fixed known-harmless option ID list is empty.
Classification is conservative: direct known global/host HTTP/HTTPS/FTP,
HTTP(S) Auto-Detect, generic Acquire::Proxy (unqualified semantics), old
ProxyAutoDetect spelling (unqualified), and Binary-specific wrappers for fixed
apt/apt-get/apt-helper/apt-config or an unidentified binary enum. Unknown
Acquire/Binary/other keys remain explicitly unqualified. No raw key, host,
value, credential, configuration dump, or digest of that data is exported.
Only a SINGLE exact documented transport Proxy global/host literal DIRECT in
known scope and no competing/unknown/autodetect entries may be flagged as
conditional LOCAL independent review candidate; not local correction approval
or execution permission. Other nonempty values, competing options, unknowns,
generic aliases, uncertain host shape and malformed input remain blocked.
The original predicate is retained, no bypass/disable/unset/override of proxy
or APT config. Read-only exact dpkg-query checks the two installed package
versions before one apt-config dump in a private direct-IP namespace. No package
download, update, install, auto-detect invocation, proxy connection, or reader.
No retrospective proof of R5 or prior read-only runner. A new run may differ.
