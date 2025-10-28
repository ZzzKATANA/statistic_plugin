import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

import {JOKES} from './jokes';

interface FileStats {
  totalFiles: number;
  totalLines: number;
  emptyLines: number;
  totalChars: number;
  totalSize: number;
  filesByType: Map<string, number>;
  sizeByType: Map<string, number>;
  linesByType: Map<string, number>;
}

function getRandomJoke(): string {
  const i = Math.floor(Math.random() * JOKES.length);
  return JOKES[i] ?? 'Сегодня без цитаты :)';
}

const handled = new Set<string>();

export function activate(context: vscode.ExtensionContext) {
  const opened = vscode.workspace.onDidOpenTextDocument(async (doc) => {
    if (!doc.isUntitled) return;

    const key = doc.uri.toString();
    if (handled.has(key)) return;
    handled.add(key);

    const editor = await vscode.window.showTextDocument(doc);
    const line = `// ${getRandomJoke()}\n`;
    await editor.edit((b) => b.insert(new vscode.Position(0, 0), line));
  });

  const statsCommand = vscode.commands.registerCommand(
      'extension.showProjectStats', async () => {
        await showProjectStats();
      });

  context.subscriptions.push(opened);
  context.subscriptions.push(statsCommand);
}

async function showProjectStats() {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];

  if (!workspaceFolder) {
    vscode.window.showErrorMessage('Откройте папку с проектом!');
    return;
  }

  await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Анализирую проект...',
        cancellable: false
      },
      async () => {
        const stats = await analyzeProject(workspaceFolder.uri.fsPath);

        showStatsPanel(stats);
      });
}

async function analyzeProject(rootPath: string): Promise<FileStats> {
  const stats: FileStats = {
    totalFiles: 0,
    totalLines: 0,
    emptyLines: 0,
    totalChars: 0,
    totalSize: 0,
    filesByType: new Map(),
    sizeByType: new Map(),
    linesByType: new Map()
  };

  await scanDirectory(rootPath, stats);

  return stats;
}

async function scanDirectory(dirPath: string, stats: FileStats) {
  try {
    const entries = fs.readdirSync(dirPath, {withFileTypes: true});

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        if (shouldSkipDirectory(entry.name)) {
          continue;
        }
        await scanDirectory(fullPath, stats);
      } else if (entry.isFile()) {
        await analyzeFile(fullPath, stats);
      }
    }
  } catch (error) {
  }
}

function shouldSkipDirectory(name: string): boolean {
  const skipDirs = [
    'node_modules', '.git', 'dist', 'build', 'out', '__pycache__', '.vscode',
    'venv', 'bin', 'obj'
  ];

  return skipDirs.includes(name);
}

async function analyzeFile(filePath: string, stats: FileStats) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');

    const fileSize = fs.statSync(filePath).size;

    if (fileSize > 1024 * 1024 * 10) {
      return;
    }

    const ext = path.extname(filePath).toLowerCase() || 'no_ext';

    const lines = content.split('\n');

    const emptyLines = lines.filter(line => line.trim() === '').length;

    stats.totalFiles++;
    stats.totalLines += lines.length;
    stats.emptyLines += emptyLines;
    stats.totalChars += content.length;
    stats.totalSize += fileSize;

    const currentFileCount = stats.filesByType.get(ext) || 0;
    stats.filesByType.set(ext, currentFileCount + 1);

    const currentSize = stats.sizeByType.get(ext) || 0;
    stats.sizeByType.set(ext, currentSize + fileSize);

    const currentLines = stats.linesByType.get(ext) || 0;
    stats.linesByType.set(ext, currentLines + lines.length);

  } catch (error) {
  }
}

function showStatsPanel(stats: FileStats) {
  const panel = vscode.window.createWebviewPanel(
      'projectStats', 'Статистика проекта', vscode.ViewColumn.One, {});

  panel.webview.html = getStatsHtml(stats);
}

function getStatsHtml(stats: FileStats): string {
  const formatSize = (bytes: number) => {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(2)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const formatNumber = (num: number) => {
    return num.toLocaleString('ru-RU');
  };

  const sortedTypes =
      Array.from(stats.filesByType.entries()).sort((a, b) => b[1] - a[1]);

  let tableRows = '';
  for (const [ext, count] of sortedTypes) {
    const size = stats.sizeByType.get(ext) || 0;
    const lines = stats.linesByType.get(ext) || 0;
    const percentage = ((count / stats.totalFiles) * 100).toFixed(1);

    tableRows += `
      <tr>
        <td>${ext}</td>
        <td>${count}</td>
        <td>${percentage}%</td>
        <td>${lines}</td>
        <td>${formatSize(size)}</td>
      </tr>
    `;
  }

  const codeLines = stats.totalLines - stats.emptyLines;

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Статистика проекта</title>
    </head>
    <body>
      <h1>Статистика проекта</h1>
      
      <h2>Общая информация</h2>
      <p><b>Всего файлов:</b> ${formatNumber(stats.totalFiles)}</p>
      <p><b>Всего строк:</b> ${formatNumber(stats.totalLines)}</p>
      <p><b>Строк с кодом:</b> ${formatNumber(codeLines)}</p>
      <p><b>Пустых строк:</b> ${formatNumber(stats.emptyLines)}</p>
      <p><b>Всего символов:</b> ${formatNumber(stats.totalChars)}</p>
      <p><b>Общий размер:</b> ${formatSize(stats.totalSize)}</p>
      
      <h2>По типам файлов</h2>
      <table border="1" cellpadding="5" cellspacing="0">
        <thead>
          <tr>
            <th>Расширение</th>
            <th>Файлов</th>
            <th>Доля от проекта</th>
            <th>Строк</th>
            <th>Размер</th>
          </tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
      </table>
    </body>
    </html>
  `;
}

export function deactivate() {}