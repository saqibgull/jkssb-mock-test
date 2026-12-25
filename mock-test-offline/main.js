const { app, BrowserWindow, Menu } = require("electron");
const path = require("path");

function createWindow() {
  const win = new BrowserWindow({
    width: 980,
    height: 760,
    minWidth: 480,
    minHeight: 600,
    title: "JKSSB AHTO Mock Test",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Clean app look: hide default File/Edit/View menu bar
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
