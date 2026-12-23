// The stored or the system's colour scheme before the first paint; the same
// key as ThemeProvider.tsx. A file of its own: the policy allows no inline
// script.
try {
  var stored = localStorage.getItem("glo-theme");
  var dark =
    stored === "dark" ||
    (stored !== "light" &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
} catch {
  // Without storage the page starts light.
}
