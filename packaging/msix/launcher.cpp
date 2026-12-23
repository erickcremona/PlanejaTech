// Isolated technical rehearsal: a native entry point opens the bundled
// runtime with the fixed launcher script; no shell or caller-chosen arguments.
#include <windows.h>
#include <string>
#include <iostream>

int wmain() {
  wchar_t exePath[32768];
  DWORD len = GetModuleFileNameW(nullptr, exePath, ARRAYSIZE(exePath));
  if (!len || len >= ARRAYSIZE(exePath)) return 1;
  std::wstring root(exePath, len);
  auto slash = root.find_last_of(L'\\');
  if (slash == std::wstring::npos) return 1;
  root.resize(slash);
  const std::wstring node = root + L"\\runtime\\node.exe";
#ifdef PLANEJA_CI_QA_ONLY
  const std::wstring script = root + L"\\packaging\\msix\\qa-entry.mjs";
#else
  const std::wstring script = root + L"\\packaging\\msix\\launcher.mjs";
#endif
  std::wstring command = L"\"" + node + L"\" \"" + script + L"\"";
  // Only this launcher and its child environment are affected.
  SetEnvironmentVariableW(L"NODE_OPTIONS", nullptr);
  SetEnvironmentVariableW(L"NODE_PATH", nullptr);
  SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", nullptr);
  STARTUPINFOW si = {};
  si.cb = sizeof(si);
  PROCESS_INFORMATION pi = {};
  if (!CreateProcessW(node.c_str(), command.data(), nullptr, nullptr, FALSE,
                      0, nullptr, root.c_str(), &si, &pi)) {
    std::wcerr << L"Nao foi possivel abrir o PlanejaTech.\n";
    return 1;
  }
  CloseHandle(pi.hThread);
  DWORD code = 1;
  if (WaitForSingleObject(pi.hProcess, INFINITE) == WAIT_OBJECT_0)
    GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hProcess);
  return static_cast<int>(code);
}
