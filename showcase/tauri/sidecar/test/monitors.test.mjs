// Several monitors on Windows: the window list says which monitor each window is on and which one the user is
// working on, and "monitor:N" names one whole display for take_screenshot and draw. Run: npm test
import assert from 'node:assert/strict';
import test from 'node:test';
import { describeMonitor, formatWindows, frontLine, monitorTarget } from '../tools.mjs';

const twoMonitors = {
  ok: true,
  monitors: [
    { n: 1, bounds: [-1920, 0, 1920, 1080], scale: 1, primary: false, front: false, cursor: false },
    { n: 2, bounds: [0, 0, 2560, 1440], scale: 1, primary: true, front: true, cursor: true },
  ],
  windows: [
    { id: 11, app: 'Code', title: 'main.rs', bounds: [0, 0, 2560, 1400], monitor: 2, frontApp: true },
    { id: 22, app: 'Spotify', title: '', bounds: [-1900, 10, 1200, 800], monitor: 1 },
    { id: 33, app: 'Chrome', title: 'Docs', bounds: [-1920, 0, 1920, 1040], monitor: 1 },
  ],
};

test('monitorTarget reads the ways a model writes a monitor', () => {
  assert.equal(monitorTarget('monitor:2'), 'monitor:2');
  assert.equal(monitorTarget('Monitor 2'), 'monitor:2');
  assert.equal(monitorTarget(' monitor:02 '), 'monitor:2');
  assert.equal(monitorTarget('screen'), null);
  assert.equal(monitorTarget('Monitor Settings'), null);
  assert.equal(monitorTarget(undefined), null);
});

test('describeMonitor says where it is and whether the user is there', () => {
  assert.equal(describeMonitor(twoMonitors.monitors[0], 2), 'Monitor 1 (leftmost, 1920×1080)');
  assert.equal(describeMonitor(twoMonitors.monitors[1], 2), 'Monitor 2 (rightmost, main display, 2560×1440, THE USER IS HERE (mouse pointer))');
  assert.equal(describeMonitor({ n: 1, bounds: [0, 0, 1920, 1080], primary: true }, 1), 'Monitor 1 (main display, 1920×1080)');
});

test('Windows windows are grouped by monitor, with ids to target the other one', () => {
  const text = formatWindows(twoMonitors);
  const lines = text.split('\n');
  assert.equal(lines[0], 'Monitor 1 (leftmost, 1920×1080):');
  assert.ok(lines[1].includes('window:22  Spotify'));
  assert.ok(lines[2].includes('window:33  Chrome — Docs'));
  assert.ok(lines[3].startsWith('Monitor 2 ('));
  assert.ok(lines[4].includes('window:11  Code — main.rs  (frontmost app)'));
  assert.match(text, /monitor:N/);
  assert.doesNotMatch(text, /Workspace/);
});

test('the mouse pointer says where the user is, even when the app in front is on the other monitor', () => {
  // Asked by voice from the right monitor: the mouse moved there, the left app kept the focus.
  const res = { ...twoMonitors, monitors: [
    { n: 1, bounds: [0, 0, 1920, 1080], primary: true, front: true, cursor: false },
    { n: 2, bounds: [1920, 0, 1920, 1080], primary: false, front: false, cursor: true },
  ] };
  const text = formatWindows(res);
  assert.match(text, /Monitor 1 \(leftmost, main display, 1920×1080, the app in front is here\):/);
  assert.match(text, /Monitor 2 \(rightmost, 1920×1080, THE USER IS HERE \(mouse pointer\)\):/);
  assert.match(text, /"This monitor" means monitor 2 .*"my other monitor" means monitor 1,/);
});

test('a monitor with no windows says so; a window on an unknown monitor still shows', () => {
  const text = formatWindows({ ...twoMonitors, windows: [{ id: 5, app: 'Notepad', monitor: 9 }] });
  assert.match(text, /Monitor 1[^\n]*:\n {2}window:5 {2}Notepad/);
  assert.match(text, /Monitor 2[^\n]*:\n {2}\(no windows\)/);
});

test('Linux lists (workspaces, no monitors field) are unchanged', () => {
  const text = formatWindows({ activeWorkspace: 1, windows: [{ id: 1, app: 'kitty', workspace: 1 }] });
  assert.equal(text, 'Workspace 1 (current):\n  window:1  kitty');
});

test('the live "where they are" line names the monitor with the mouse, not the one with the app in front', () => {
  // Clicked into Terminal on the left, then moved only the mouse to the right monitor and asked.
  const line = frontLine({ app: 'Terminal', monitor: 1, monitors: 2, cursorMonitor: 2 }, 'Dexter');
  assert.match(line, /Dexter's mouse pointer is on monitor 2, so that is "this monitor" \(Terminal is on monitor 1, but the mouse decides\); "my other monitor" means monitor 1\./);
  assert.match(line, /take_screenshot target 'monitor:N'/);
  // Same monitor: no "but the mouse decides".
  assert.match(frontLine({ app: 'Terminal', monitor: 1, monitors: 2, cursorMonitor: 1 }, 'Dexter'), /monitor 1, so that is "this monitor"; "my other monitor" means monitor 2\./);
  // One monitor, or an older helper: the line is as before.
  assert.doesNotMatch(frontLine({ app: 'Terminal', monitor: 1 }, 'Dexter'), /Monitors/);
  assert.doesNotMatch(frontLine({ app: 'Terminal', monitors: 1, cursorMonitor: 1 }, 'Dexter'), /Monitors/);
});
