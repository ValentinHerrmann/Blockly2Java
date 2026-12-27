/**
 * @license
 * Copyright 2023 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as Blockly from 'blockly';
import {javaGenerator} from './generators/java';
import {save, load} from './serialization';
import {toolbox} from './toolbox.js';
import { normalMethodFlyoutCategory, staticMethodFlyoutCategory, normalAttrFlyoutCategory, localVarFlyoutCategory, staticAttrFlyoutCategory, paramFlyoutCategory, allVariablesFlyoutCategory, allAttrFlyoutCategory } from './blocks/java_variable_blocks.js';
import './blocks/constructor.js';
import './blocks/java_method_blocks.js';
import './blocks/java_object_call_blocks.js';
import './blocks/java_graphics_blocks.js';
import './blocks/text.js';
import './blocks/custom_loops.js';
import './blocks/arrays.js';
import './blocks/lists.js';
import {getClassName, setClassName} from "./generators/javascript/javascript_generator";
import LocalStorageManager from "./utils/LocalStorageManager.js";

import './styles/stylesheet.css';
import './index.css';

// Utility classes
import { CodeTransformer } from './utils/CodeTransformer';
import { IdeBridge } from './utils/IdeBridge';
import { RestManager } from './utils/RestManager';
import { UiManager } from './utils/UiManager';
import { GitService } from './utils/GitService';
import { GitDialog } from './utils/GitDialog';
import { ToolboxConfigManager } from './utils/ToolboxConfigManager';
import { WorkspaceManager, FULL_ACTIVE_CONFIG } from './utils/WorkspaceManager';
import { BlocklyOverlayManager } from './utils/BlocklyOverlayManager';
import { templates as TOOLBOX_TEMPLATES } from './toolbox_templates/index.js';

// Module-level state
export let ws;

/** Guard: prevents the workspace change listener from re-entering onBlocksChange
 *  while a background multi-pass generation is in progress. */
let _batchGenerating = false;
let _skipUnloadWarning = false;

function hideIdeLoadingOverlay() {
  const overlay = document.getElementById('ideLoadingOverlay');
  if (!overlay) return;
  overlay.classList.add('ide-loading-overlay--hidden');
}

// Instantiate managers
// Passing onXmlLoaded as callback for REST response
const restManager = new RestManager(onXmlLoaded, UiManager.showCodeDiv);

/**
 * Applies runtime patches/fixes to the Blockly core module because the local
 * changes in `src/core` are not compiled by the project's build system.
 */
function applyBlocklyPatches() {
  // 1. Track the last pointerdown/mousedown target to detect clicks inside bubbles.
  let lastPointerDownTarget = null;

  const handlePointerDown = (e) => {
    lastPointerDownTarget = e.target;
  };

  globalThis.document?.addEventListener('pointerdown', handlePointerDown, true);
  globalThis.document?.addEventListener('mousedown', handlePointerDown, true);

  // 2. Patch hideChaff to close mutator and comment bubbles when clicking outside.
  if (Blockly.WorkspaceSvg?.prototype) {
    const originalHideChaff = Blockly.WorkspaceSvg.prototype.hideChaff;
    Blockly.WorkspaceSvg.prototype.hideChaff = function (onlyClosePopups) {
      // Call original hideChaff to hide dropdowns and widgetDiv
      originalHideChaff.call(this, onlyClosePopups);

      // If the last click was inside a bubble, do not close any bubbles.
      if (lastPointerDownTarget?.closest('.blocklyBubbleCanvas')) {
        return;
      }

      // Close all mutators and comments
      const blocks = this.getAllBlocks(false);
      for (const block of blocks) {
        if (typeof block.getIcons === 'function') {
          for (const icon of block.getIcons()) {
            if (
              typeof icon.bubbleIsVisible === 'function' &&
              icon.bubbleIsVisible() &&
              typeof icon.setBubbleVisible === 'function'
            ) {
              icon.setBubbleVisible(false);
            }
          }
        }
      }
    };
  }

  // 3. Patch MutatorIcon to debounce recomposition and ignore intermediate field changes.
  if (Blockly.icons?.MutatorIcon) {
    const originalIsIgnorable = Blockly.icons.MutatorIcon.isIgnorableMutatorEvent;
    Blockly.icons.MutatorIcon.isIgnorableMutatorEvent = function (e) {
      if (!e) return true;
      return (
        originalIsIgnorable.call(this, e) ||
        e.type === 'block_field_intermediate_change' ||
        (Blockly.Events && e.type === Blockly.Events.BLOCK_FIELD_INTERMEDIATE_CHANGE)
      );
    };

    Blockly.icons.MutatorIcon.prototype.createMiniWorkspaceChangeListener = function () {
      return (e) => {
        if (!Blockly.icons.MutatorIcon.isIgnorableMutatorEvent(e)) {
          if (this.updateWorkspacePid) {
            clearTimeout(this.updateWorkspacePid);
          }
          this.updateWorkspacePid = setTimeout(() => {
            this.updateWorkspacePid = null;
            this.recomposeSourceBlock();
          }, 300);
        }
      };
    };
  }

  // 4. Override list translations for arrays in German
  if (Blockly.Msg) {
    Blockly.Msg["LISTS_INLIST"] = "im Array";
    Blockly.Msg["LISTS_INDEX_OF_INPUT_IN_LIST"] = "im Array";
    Blockly.Msg["LISTS_GET_INDEX_INPUT_IN_LIST"] = "im Array";
    Blockly.Msg["LISTS_SET_INDEX_INPUT_IN_LIST"] = "im Array";
    Blockly.Msg["LISTS_GET_SUBLIST_INPUT_IN_LIST"] = "im Array";
    Blockly.Msg["LISTS_CREATE_EMPTY_TITLE"] = "erzeuge ein leeres Array";
    Blockly.Msg["LISTS_CREATE_EMPTY_TOOLTIP"] = "Erzeugt ein leeres Array ohne Inhalt.";
    Blockly.Msg["LISTS_CREATE_WITH_CONTAINER_TITLE_ADD"] = "Array";
    Blockly.Msg["LISTS_CREATE_WITH_CONTAINER_TOOLTIP"] = "Hinzufügen, entfernen und sortieren von Elementen.";
    Blockly.Msg["LISTS_CREATE_WITH_INPUT_WITH"] = "erzeuge Array mit";
    Blockly.Msg["LISTS_CREATE_WITH_ITEM_TOOLTIP"] = "Ein Element zum Array hinzufügen.";
    Blockly.Msg["LISTS_CREATE_WITH_TOOLTIP"] = "Erzeugt ein Array aus den angegebenen Elementen.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_FIRST"] = "Extrahiert das erste Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_FROM"] = "Extrahiert das Element an der angegebenen Position im Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_LAST"] = "Extrahiert das letzte Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_RANDOM"] = "Extrahiert ein zufälliges Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_REMOVE_FIRST"] = "Extrahiert und entfernt das erste Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_REMOVE_FROM"] = "Extrahiert und entfernt das Element an der angegebenen Position aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_REMOVE_LAST"] = "Extrahiert und entfernt das letzte Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_GET_REMOVE_RANDOM"] = "Extrahiert und entfernt ein zufälliges Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_REMOVE_FIRST"] = "Entfernt das erste Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_REMOVE_FROM"] = "Entfernt das Element an der angegebenen Position aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_REMOVE_LAST"] = "Entfernt das letzte Element aus dem Array.";
    Blockly.Msg["LISTS_GET_INDEX_TOOLTIP_REMOVE_RANDOM"] = "Entfernt ein zufälliges Element aus dem Array.";
    Blockly.Msg["LISTS_GET_SUBLIST_START_FIRST"] = "nimm Teil-Array ab erstes";
    Blockly.Msg["LISTS_GET_SUBLIST_START_FROM_END"] = "nimm Teil-Array ab von hinten";
    Blockly.Msg["LISTS_GET_SUBLIST_START_FROM_START"] = "nimm Teil-Array ab";
    Blockly.Msg["LISTS_GET_SUBLIST_TOOLTIP"] = "Erstellt eine Kopie mit dem angegebenen Abschnitt des Arrays.";
    Blockly.Msg["LISTS_ISEMPTY_TOOLTIP"] = "Ist wahr, falls das Array leer ist.";
    Blockly.Msg["LISTS_LENGTH_TOOLTIP"] = "Die Anzahl von Elementen im Array.";
    Blockly.Msg["LISTS_REPEAT_TITLE_TYPE"] = "erzeuge Array vom Typ";
    Blockly.Msg["LISTS_REPEAT_TITLE_LENGTH"] = "mit Länge";
    Blockly.Msg["LISTS_REPEAT_TOOLTIP"] = "Erzeugt ein Array mit der angegebenen Länge ohne Werte.";
    Blockly.Msg["LISTS_REVERSE_TOOLTIP"] = "Kehre eine Kopie eines Arrays um.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_INSERT_FIRST"] = "Fügt das Element an den Anfang des Arrays an.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_INSERT_FROM"] = "Fügt das Element an der angegebenen Position in das Array ein.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_INSERT_LAST"] = "Fügt das Element ans Ende des Arrays an.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_INSERT_RANDOM"] = "Fügt das Element zufällig in das Array ein.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_SET_FIRST"] = "Setzt das erste Element im Array.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_SET_FROM"] = "Setzt das Element an der angegebenen Position im Array.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_SET_LAST"] = "Setzt das letzte Element ins Array.";
    Blockly.Msg["LISTS_SET_INDEX_TOOLTIP_SET_RANDOM"] = "Setzt ein zufälliges Element im Array.";
    Blockly.Msg["LISTS_SORT_TOOLTIP"] = "Eine Kopie eines Arrays sortieren.";
    Blockly.Msg["LISTS_SPLIT_LIST_FROM_TEXT"] = "Array aus Text erstellen";
    Blockly.Msg["LISTS_SPLIT_TEXT_FROM_LIST"] = "Text aus Array erstellen";
    Blockly.Msg["LISTS_SPLIT_TOOLTIP_JOIN"] = "Array mit Texten in einen Text vereinen, getrennt durch ein Trennzeichen.";
    Blockly.Msg["LISTS_SPLIT_TOOLTIP_SPLIT"] = "Text in ein Array mit Texten aufteilen, unterbrochen bei jedem Trennzeichen.";

    // German translations for list blocks
    Blockly.Msg["LIST_INLIST"] = "in der Liste";
    Blockly.Msg["LIST_INDEX_OF_INPUT_IN_LIST"] = "in der Liste";
    Blockly.Msg["LIST_GET_INDEX_INPUT_IN_LIST"] = "in der Liste";
    Blockly.Msg["LIST_SET_INDEX_INPUT_IN_LIST"] = "in der Liste";
    Blockly.Msg["LIST_GET_SUBLIST_INPUT_IN_LIST"] = "in der Liste";
    Blockly.Msg["LIST_CREATE_EMPTY_TITLE"] = "erzeuge eine leere Liste";
    Blockly.Msg["LIST_CREATE_EMPTY_TOOLTIP"] = "Erzeugt eine leere Liste ohne Inhalt.";
    Blockly.Msg["LIST_CREATE_WITH_CONTAINER_TITLE_ADD"] = "Liste";
    Blockly.Msg["LIST_CREATE_WITH_CONTAINER_TOOLTIP"] = "Hinzufügen, entfernen und sortieren von Elementen.";
    Blockly.Msg["LIST_CREATE_WITH_INPUT_WITH"] = "erzeuge Liste mit";
    Blockly.Msg["LIST_CREATE_WITH_ITEM_TOOLTIP"] = "Ein Element zur Liste hinzufügen.";
    Blockly.Msg["LIST_CREATE_WITH_TOOLTIP"] = "Erzeugt eine Liste aus den angegebenen Elementen.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_FIRST"] = "Extrahiert das erste Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_FROM"] = "Extrahiert das Element an der angegebenen Position in der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_LAST"] = "Extrahiert das letzte Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_RANDOM"] = "Extrahiert ein zufälliges Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_REMOVE_FIRST"] = "Extrahiert und entfernt das erste Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_REMOVE_FROM"] = "Extrahiert und entfernt das Element an der angegebenen Position aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_REMOVE_LAST"] = "Extrahiert und entfernt das letzte Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_GET_REMOVE_RANDOM"] = "Extrahiert und entfernt ein zufälliges Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_REMOVE_FIRST"] = "Entfernt das erste Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_REMOVE_FROM"] = "Entfernt das Element an der angegebenen Position aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_REMOVE_LAST"] = "Entfernt das letzte Element aus der Liste.";
    Blockly.Msg["LIST_GET_INDEX_TOOLTIP_REMOVE_RANDOM"] = "Entfernt ein zufälliges Element aus der Liste.";
    Blockly.Msg["LIST_GET_SUBLIST_START_FIRST"] = "nimm Teil-Liste ab erstes";
    Blockly.Msg["LIST_GET_SUBLIST_START_FROM_END"] = "nimm Teil-Liste ab von hinten";
    Blockly.Msg["LIST_GET_SUBLIST_START_FROM_START"] = "nimm Teil-Liste ab";
    Blockly.Msg["LIST_GET_SUBLIST_TOOLTIP"] = "Erstellt eine Kopie mit dem angegebenen Abschnitt der Liste.";
    Blockly.Msg["LIST_ISEMPTY_TOOLTIP"] = "Ist wahr, falls die Liste leer ist.";
    Blockly.Msg["LIST_LENGTH_TOOLTIP"] = "Die Anzahl von Elementen in der Liste.";
    Blockly.Msg["LIST_REPEAT_TITLE_TYPE"] = "erzeuge Liste vom Typ";
    Blockly.Msg["LIST_REPEAT_TITLE_LENGTH"] = "mit Länge";
    Blockly.Msg["LIST_REPEAT_TOOLTIP"] = "Erzeugt eine Liste mit der angegebenen Länge ohne Werte.";
    Blockly.Msg["LIST_REVERSE_TOOLTIP"] = "Kehre eine Kopie einer Liste um.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_INSERT_FIRST"] = "Fügt das Element an den Anfang der Liste an.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_INSERT_FROM"] = "Fügt das Element an der angegebenen Position in die Liste ein.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_INSERT_LAST"] = "Fügt das Element ans Ende der Liste an.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_INSERT_RANDOM"] = "Fügt das Element zufällig in die Liste ein.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_SET_FIRST"] = "Setzt das erste Element in der Liste.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_SET_FROM"] = "Setzt das Element an der angegebenen Position in der Liste.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_SET_LAST"] = "Setzt das letzte Element in die Liste.";
    Blockly.Msg["LIST_SET_INDEX_TOOLTIP_SET_RANDOM"] = "Setzt ein zufälliges Element in der Liste.";
    Blockly.Msg["LIST_SORT_TOOLTIP"] = "Eine Kopie einer Liste sortieren.";
    Blockly.Msg["LIST_SPLIT_LIST_FROM_TEXT"] = "Liste aus Text erstellen";
    Blockly.Msg["LIST_SPLIT_TEXT_FROM_LIST"] = "Text aus Liste erstellen";
    Blockly.Msg["LIST_SPLIT_TOOLTIP_JOIN"] = "Liste mit Texten in einen Text vereinen, getrennt durch ein Trennzeichen.";
    Blockly.Msg["LIST_SPLIT_TOOLTIP_SPLIT"] = "Text in eine Liste mit Texten aufteilen, unterbrochen bei jedem Trennzeichen.";
  }
}

// ---------------------------------------------------------------------------
// Step 1 – Initialization  (page opens)
// ---------------------------------------------------------------------------

/**
 * Entry point — called once when the page opens.
 * Orchestrates theme creation, Blockly injection, responsive layout setup,
 * initial load, first code generation, and listener registration.
 */
function init() {
  applyBlocklyPatches();
  const theme = UiManager.setupTheme();
  ws = setupBlockly(theme);
  UiManager.setupLayout(ws);

  // Restore a toolbox config that was applied in a previous session,
  // or apply the 'Alles' template when the page is opened for the first time.
  const storedToolboxConfig = ToolboxConfigManager.loadStored();
  const allesTemplate = TOOLBOX_TEMPLATES.find(t => t.id === 'alles')?.config ?? FULL_ACTIVE_CONFIG;
  ToolboxConfigManager.applyConfig(storedToolboxConfig ?? allesTemplate, ws);

  // Load the initial state from storage and run the code.
  // Restore previously selected IDE file (if any) so a refresh keeps selection.
  const stored = LocalStorageManager.getStoredSelectedFileName();
  const lastJava = LocalStorageManager.getStoredLastJavaFileName();
  if (stored) {
    IdeBridge.selected_file_name = stored;
    if (stored.endsWith('.java')) IdeBridge.last_java_file_name = stored;
  } else if (lastJava) {
    IdeBridge.last_java_file_name = lastJava;
  }

  setupUnloadGuard();

  // Keep visible by default; hide as soon as IDE bridge becomes available.
  hideIdeLoadingOverlayIfReady();

  load(ws);
  // Ensure existing for-loop variables are typed as local so they are
  // available to `java_local_var_*` blocks.
  ensureForLoopVarsAreLocal(ws);
  //onBlocksChange();

  // Initialise the overlay manager that guards Blockly when Java was manually edited.
  BlocklyOverlayManager.init({
    getIDECode:     () => IdeBridge.getCurrentIDECode(),
    getClassName:   () => IdeBridge.selected_file_name.replace('.java', ''),
    onBlocksChange: () => onBlocksChange(),
  });

  // Show overlay immediately if the initially loaded class is already flagged.
  const initialClassName = IdeBridge.selected_file_name.replace('.java', '');
  BlocklyOverlayManager.updateForClass(initialClassName);

  // Helper to update the footer logo based on the active theme
  const updateFooterLogo = (theme) => {
    const logo = document.getElementById('footerLogo');
    if (logo) {
      logo.src = theme === 'bright' ? 'assets/B2J_flat_bright.svg' : 'assets/B2J_flat.svg';
    }
  };

  // Set up theme toggle button listener
  const themeToggleBtn = document.getElementById('themeToggleBtn');
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
      const newTheme = currentTheme === 'bright' ? 'dark' : 'bright';
      
      document.documentElement.setAttribute('data-theme', newTheme);
      localStorage.setItem('b2j-theme', newTheme);
      
      // Update toggle button title for accessibility
      themeToggleBtn.title = newTheme === 'bright' ? 'Dunkles Design aktivieren' : 'Helles Design aktivieren';
      themeToggleBtn.setAttribute('aria-label', themeToggleBtn.title);
      
      // Update Blockly theme
      ws.setTheme(UiManager.setupTheme());
      
      // Update Monaco theme
      syncMonacoTheme();
      
      // Copy variables to bottom section
      copyIdeStylesToBottomSection();

      // Update footer logo
      updateFooterLogo(newTheme);
    });
    
    // Set initial button title and footer logo based on current theme
    const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    themeToggleBtn.title = currentTheme === 'bright' ? 'Dunkles Design aktivieren' : 'Helles Design aktivieren';
    themeToggleBtn.setAttribute('aria-label', themeToggleBtn.title);
    updateFooterLogo(currentTheme);
  }

  setupListeners(ws);
}

/**
 * Copies the CSS variables from the IDE container to the B2J bottom section.
 */
function copyIdeStylesToBottomSection() {
  const ideDiv = document.getElementById('ide');
  const ideBottomSection = document.getElementById('ideBottomSection');
  if (ideDiv && ideBottomSection) {
    // Clear all existing custom property styles first to prevent mixing
    for (let i = ideBottomSection.style.length - 1; i >= 0; i--) {
      const prop = ideBottomSection.style[i];
      if (prop.startsWith('--')) {
        ideBottomSection.style.removeProperty(prop);
      }
    }
    // Copy current properties
    for (let i = 0; i < ideDiv.style.length; i++) {
      const prop = ideDiv.style[i];
      if (prop.startsWith('--')) {
        ideBottomSection.style.setProperty(prop, ideDiv.style.getPropertyValue(prop));
      }
    }
  }
}

/**
 * Updates the Monaco editor themes based on the currently set theme.
 */
function syncMonacoTheme() {
  const isBright = document.documentElement.getAttribute('data-theme') === 'bright';
  const monacoTheme = isBright ? 'myCustomThemeLight' : 'myCustomThemeDark';
  
  if (globalThis.online_ide_access) {
    const ideAccess = globalThis.online_ide_access.getIDE?.('Java');
    const ide = ideAccess?.ide;
    if (ide) {
      // Set main editor theme
      const mainEditor = ide.getMainEditor?.();
      if (mainEditor) {
        mainEditor.updateOptions({ theme: monacoTheme });
      }
      
      // Set REPL/console editor theme
      const replEditor = ide.getReplEditor?.();
      if (replEditor) {
        replEditor.updateOptions({ theme: monacoTheme });
      }
    }
  }
}

function hideIdeLoadingOverlayIfReady() {
  const ideAccess = globalThis.online_ide_access?.getIDE?.('Java');
  if (ideAccess) hideIdeLoadingOverlay();
}

/**
 * Installs unload protection for session-ending exits.
 *
 * IMPORTANT: Browsers only allow their native beforeunload prompt on tab-close/
 * browser-close. Custom HTML dialogs are blocked there.
 *
 * We suppress the warning for known reload actions because sessionStorage
 * survives reload and should not trigger a data-loss warning.
 */
function setupUnloadGuard() {
  const markReload = () => {
    _skipUnloadWarning = true;
    setTimeout(() => {
      _skipUnloadWarning = false;
    }, 2000);
  };

  // Warn on potential session-ending exits.
  globalThis.addEventListener('beforeunload', (event) => {
    if (_skipUnloadWarning) return;
    event.preventDefault();
    event.returnValue = '';
  });

  // Do not warn on keyboard-triggered reload.
  document.addEventListener('keydown', (event) => {
    const isReloadShortcut =
      event.key === 'F5' ||
      ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r');
    if (!isReloadShortcut) return;
    markReload();
  }, true);

}

/**
 * Injects Blockly into the page with the given theme.
 * @param {Blockly.Theme} theme
 * @returns {Blockly.WorkspaceSvg} the created workspace
 */
function setupBlockly(theme) {
  const blocklyDiv = document.getElementById('blocklyDiv');

  const workspace = Blockly.inject(blocklyDiv, {
    toolbox,
    theme,
  });

  // Dynamic flyout categories.
  workspace.registerToolboxCategoryCallback('JAVA_METHOD_NORMAL', normalMethodFlyoutCategory);
  workspace.registerToolboxCategoryCallback('JAVA_METHOD_STATIC', staticMethodFlyoutCategory);
  workspace.registerToolboxCategoryCallback('JAVA_NORMAL_ATTR', normalAttrFlyoutCategory);
  workspace.registerToolboxCategoryCallback('JAVA_LOCAL_VAR', localVarFlyoutCategory);
  workspace.registerToolboxCategoryCallback('JAVA_STATIC_ATTR', staticAttrFlyoutCategory);
  workspace.registerToolboxCategoryCallback('JAVA_PARAM', paramFlyoutCategory);
  workspace.registerToolboxCategoryCallback('JAVA_VARIABLES_ALL', allVariablesFlyoutCategory);
  workspace.registerToolboxCategoryCallback('JAVA_ATTR', allAttrFlyoutCategory);

  // Button callbacks: open the built-in dialog but create a typed variable.
  workspace.registerButtonCallback('CREATE_JAVA_NORMAL_ATTR',
    (btn) => Blockly.Variables.createVariableButtonHandler(btn.getTargetWorkspace(), null, ''));
  workspace.registerButtonCallback('CREATE_JAVA_LOCAL_VAR',
    (btn) => Blockly.Variables.createVariableButtonHandler(btn.getTargetWorkspace(), null, 'local'));
  workspace.registerButtonCallback('CREATE_JAVA_STATIC_ATTR',
    (btn) => Blockly.Variables.createVariableButtonHandler(btn.getTargetWorkspace(), null, 'static'));

  // Open collapsible toolbox folders as soon as the mouse hovers over them.
  enableToolboxFolderHoverOpen(workspace);

  // Toolbox config editor button.
  document.getElementById('toolboxConfigBtn')?.addEventListener('click', () => {
    ToolboxConfigManager.openConfigEditor(ws, FULL_ACTIVE_CONFIG);
  });
  return workspace;
}

/**
 * Expands collapsible toolbox folders on mouse hover.
 *
 * @param {Blockly.WorkspaceSvg} workspace
 */
function enableToolboxFolderHoverOpen(workspace) {
  const toolbox = workspace.getToolbox?.();
  if (!toolbox) return;

  const toolboxDiv =
    toolbox.HtmlDiv ??
    toolbox.getDiv?.() ??
    document.querySelector('.blocklyToolboxDiv');
  if (!toolboxDiv || toolboxDiv.dataset.b2jHoverOpenBound === 'true') return;

  const getHoveredItem = (target) => {
    if (!(target instanceof Element)) return null;

    const row = target.closest('.blocklyTreeRow');
    if (!row) return null;

    const itemId = row.getAttribute('id') ?? row.closest('[id]')?.getAttribute('id');
    if (!itemId) return null;

    if (typeof toolbox.getToolboxItemById === 'function') {
      return toolbox.getToolboxItemById(itemId);
    }

    if (typeof toolbox.getToolboxItems === 'function') {
      return (
        toolbox.getToolboxItems().find((item) => item.getId?.() === itemId) ??
        null
      );
    }

    return null;
  };

  const isInsideToolboxOrFlyout = (target) => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest('.blocklyToolboxDiv, .blocklyFlyout'));
  };

  const collapseAllFolders = () => {
    if (typeof toolbox.getToolboxItems === 'function') {
      for (const item of toolbox.getToolboxItems()) {
        if (!item?.isCollapsible?.()) continue;
        if (!item.isExpanded?.()) continue;

        if (typeof item.setExpanded === 'function') {
          item.setExpanded(false);
        } else {
          item.toggleExpanded?.();
        }
      }
    }

    toolbox.clearSelection?.();
    const flyout = toolbox.getFlyout?.();
    flyout?.hide?.();
    flyout?.setVisible?.(false);
  };

  const collapseIfOutside = (target) => {
    if (isInsideToolboxOrFlyout(target)) return;
    if (workspace.isDragging?.() || workspace.currentGesture_) return;
    collapseAllFolders();
  };

  toolboxDiv.addEventListener('mouseover', (event) => {
    const item = getHoveredItem(event.target);
    if (!item?.isSelectable?.()) return;

    toolbox.setSelectedItem?.(item);

    if (!item.isCollapsible?.()) return;
    if (item.isExpanded?.()) return;

    if (typeof item.setExpanded === 'function') {
      item.setExpanded(true);
      return;
    }
    item.toggleExpanded?.();
  });

  toolboxDiv.addEventListener('mouseleave', (event) => {
    collapseIfOutside(event.relatedTarget);
  });

  // Keep folders open while moving from the category list into the flyout,
  // but collapse once the pointer leaves the flyout and is no longer on the
  // toolbox list.
  const flyoutRoot = document.querySelector('.blocklyFlyout');
  flyoutRoot?.addEventListener('mouseleave', (event) => {
    collapseIfOutside(event.relatedTarget);
  });

  document.addEventListener(
    'mouseover',
    (event) => {
      collapseIfOutside(event.target);
    },
    true,
  );

  toolboxDiv.dataset.b2jHoverOpenBound = 'true';
}

/**
 * Ensure that all `controls_for` loop iteration variables are created as
 * Java-local variables (type 'local') so they appear in the `java_local_var_*`
 * variable blocks and behave like normal local variables.
 */
function ensureForLoopVarsAreLocal(workspace) {
  try {
    const forBlocks = [
      ...workspace.getBlocksByType('controls_for', true) || [],
      ...workspace.getBlocksByType('controls_forEach', true) || [],
      ...workspace.getBlocksByType('controls_repeat_ext', true) || [],
    ];
    for (const b of forBlocks) {
      const field = b.getField && b.getField('VAR');
      if (!field) continue;
      const oldId = field.getValue();
      if (!oldId) continue;
      const oldVar = workspace.getVariableById(oldId);
      if (!oldVar) continue;
      if (oldVar.type === 'local') continue; // already correct

      // Create a fresh local variable for the loop counter, ensuring a distinct name.
      const baseName = oldVar.name || 'i';
      let newName = baseName;
      let suffix = 1;
      // Ensure we don't collide with an existing local variable of the same name.
      while (workspace.getVariable(newName, 'local')) {
        newName = `${baseName}_${suffix++}`;
      }
      const newVar = workspace.createVariable(newName, 'local');
      const newId = newVar.getId();
      // Point this loop block's VAR field at the fresh local variable.
      field.setValue(newId);
      // If the old variable is now unused anywhere, remove it to avoid
      // leaving a duplicate attribute variable behind.
      try {
        const remaining = workspace.getVariableUsesById(oldId) || [];
        if (remaining.length === 0) {
          if (workspace.variableMap && typeof workspace.variableMap.deleteVariable === 'function') {
            workspace.variableMap.deleteVariable(oldVar);
          } else {
            // Fallback: best-effort deletion.
            workspace.deleteVariableById(oldId);
          }
        }
      } catch (err) {
        // Non-fatal — leave the old variable alone if deletion fails.
        console.debug('Could not remove old loop variable', err);
      }
    }
  } catch (e) {
    console.warn('ensureForLoopVarsAreLocal failed', e);
  }
}

/**
 * Registers all workspace event listeners and the `online_ide_access` and
 * `selected_file_name` property hooks on `globalThis`.
 * @param {Blockly.WorkspaceSvg} workspace
 */
function setupListeners(workspace) {
  const hasBlocklyGesture = () => Boolean(workspace.currentGesture_);
  let pointerIsDown = false;

  const cancelBlocklyGesture = () => {
    // Defensive cleanup for rare lost-pointerup cases where Blockly keeps a
    // stale workspace gesture alive and starts panning on simple mouse moves.
    if (typeof workspace.cancelCurrentGesture === 'function') {
      workspace.cancelCurrentGesture();
    } else if (workspace.currentGesture_) {
      workspace.currentGesture_.cancel();
    }
  };

  const runAfterPointerSettles = (callback) => {
    const run = () => {
      // Let Blockly process pointerup first, then run generation logic.
      setTimeout(() => {
        cancelBlocklyGesture();
        callback();
      }, 0);
    };

    if (!pointerIsDown && !workspace.isDragging() && !hasBlocklyGesture()) {
      run();
      return;
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      document.removeEventListener('pointerup', onRelease, true);
      document.removeEventListener('pointercancel', onRelease, true);
      run();
    };
    const onRelease = () => {
      pointerIsDown = false;
      finish();
    };
    const waitForPointerToSettle = (deadline) => {
      if (finished) return;
      if (!pointerIsDown && !workspace.isDragging() && !hasBlocklyGesture()) {
        finish();
        return;
      }
      if (Date.now() >= deadline) {
        return;
      }
      setTimeout(() => waitForPointerToSettle(deadline), 100);
    };

    document.addEventListener('pointerup', onRelease, true);
    document.addEventListener('pointercancel', onRelease, true);
    // Safety net for rare lost pointerup cases: only finish after the pointer
    // and Blockly gesture state have actually settled.
    waitForPointerToSettle(Date.now() + 5000);
  };

  // Recover from occasional stale drag state: if no button is pressed while
  // Blockly still reports dragging, abort the active gesture.
  document.addEventListener('pointermove', (evt) => {
    if (evt.buttons === 0 && (workspace.isDragging() || hasBlocklyGesture())) {
      cancelBlocklyGesture();
    }
  }, true);

  // When dismissing a Blockly FieldTextInput by clicking elsewhere, the
  // pointerdown can race with blur and leave a stale gesture behind.
  document.addEventListener('pointerdown', (evt) => {
    pointerIsDown = true;
    const active = document.activeElement;
    const editingBlocklyInput =
      active?.tagName === 'INPUT' && active.closest?.('.blocklyWidgetDiv');
    const clickedWidget = evt.target?.closest?.('.blocklyWidgetDiv');
    if (editingBlocklyInput && !clickedWidget && hasBlocklyGesture()) {
      cancelBlocklyGesture();
    }
  }, true);

  // After pointer release/cancel, Blockly should have cleared any gesture.
  // If one remains, clean it up to avoid latched workspace panning.
  const scheduleGestureCleanup = () => {
    setTimeout(() => {
      if (hasBlocklyGesture()) {
        cancelBlocklyGesture();
      }
    }, 0);
  };
  document.addEventListener('pointerup', (evt) => {
    pointerIsDown = (evt.buttons ?? 0) !== 0;
    scheduleGestureCleanup();
  }, true);
  document.addEventListener('pointercancel', () => {
    pointerIsDown = false;
    scheduleGestureCleanup();
  }, true);
  document.addEventListener('mouseup', scheduleGestureCleanup, true);
  document.addEventListener('touchend', scheduleGestureCleanup, true);

  // Also clear stale gestures when pointer capture is interrupted.
  window.addEventListener('blur', () => {
    pointerIsDown = false;
    if (workspace.isDragging() || hasBlocklyGesture()) {
      cancelBlocklyGesture();
    }
  });

  // If the tab loses visibility while a gesture is active, clear it.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pointerIsDown = false;
    if (document.hidden && (workspace.isDragging() || hasBlocklyGesture())) {
      cancelBlocklyGesture();
    }
  });

  // Persist workspace state after every meaningful change.
  workspace.addChangeListener((e) => {
    if (e.isUiEvent) return;   // scrolling, zooming, etc. — skip
    save(workspace);
  });

  // When blocks are created (e.g. the user drops a new for-loop), ensure the
  // loop iteration variable is converted to a typed local variable.
  // Also handle changes to the loop variable field so the invariant is maintained
  // if the user reassigns the VAR field to a non-local variable.
  workspace.addChangeListener((e) => {
    // Handle initial creation of loop blocks.
    if (e.type === Blockly.Events.BLOCK_CREATE || e.type === 'create') {
      ensureForLoopVarsAreLocal(workspace);
      return;
    }

    // Handle changes to the VAR field on existing loop blocks.
    const isBlockChange =
      e.type === Blockly.Events.BLOCK_CHANGE || e.type === 'change';
    if (!isBlockChange) return;

    if (e.element !== 'field' || e.name !== 'VAR' || !e.blockId) return;

    const block = workspace.getBlockById(e.blockId);
    if (!block) return;

    // Only react for loop blocks that use a VAR field as their iteration variable.
    const loopTypes = new Set([
      'controls_for',
      'controls_forEach',
      'controls_repeat_ext',
    ]);
    if (!loopTypes.has(block.type)) return;

    ensureForLoopVarsAreLocal(workspace);
  });

  // Intercept assignments to globalThis.online_ide_access.
  // When the embedded IDE initialises it sets window.online_ide_access;
  // register IdeBridge callbacks at that moment.
  let _javaModifiedPollId = null;

  Object.defineProperty(globalThis, 'online_ide_access', {
    set: function(value) {
      this._online_ide_access = value;
      const ideAccess = value?.getIDE?.('Java');
      if (ideAccess) {
        hideIdeLoadingOverlay();
        globalThis.dispatchEvent(new Event('onlineide:ready'));
        // Store a direct reference on IdeBridge so it can drive IDE selection.
        IdeBridge.ideAccess = ideAccess;

        ideAccess.onFileRenamed( (prev, next) => IdeBridge.filenameChanged(prev, next));
        ideAccess.onFileDeleted( (name)       => IdeBridge.fileDeleted(name));
        ideAccess.onFileCreated( (name)       => IdeBridge.fileCreated(name));

        // Intercept the IDE's initial auto-selection: if it picks a different
        // file than what was active before the page refresh, override it once.
        const storedFile = LocalStorageManager.getStoredSelectedFileName() ?? '';
        let _initialSelectionHandled = !storedFile; // skip intercept if nothing stored
        ideAccess.onFileSelected((name) => {
          if (!_initialSelectionHandled) {
            _initialSelectionHandled = true;
            if (name !== storedFile) {
              // The IDE auto-selected the wrong file — drive it to the right one.
              // IdeBridge.selectFileInIDE will call selectFile() without a
              // suppression flag, which makes the IDE fire onFileSelected again
              // with storedFile so the workspace loads correctly.
              IdeBridge.selectFileInIDE(storedFile);
              return; // discard this event for the wrong file
            }
          }
          IdeBridge.fileSelected(name);
        });

        // ── Java-modified detection polling ───────────────────────────
        // Poll every 350 ms to compare the IDE's current code against the
        // last Blockly-generated baseline.  As soon as they diverge (= the
        // user typed something in the Java editor) we set the flag and show
        // the overlay without waiting for the next Blockly event.
        if (_javaModifiedPollId) clearInterval(_javaModifiedPollId);
        _javaModifiedPollId = setInterval(() => {
          const className = IdeBridge.selected_file_name.replace('.java', '');
          if (!className) return;
          // Already flagged — overlay is visible, nothing more to do.
          if (LocalStorageManager.isJavaModified(className)) return;
          BlocklyOverlayManager.detectAndMarkIfModified(className);
        }, 350);
      }

      // ── Lift the IDE's bottom panel into B2J's managed section ────────────
      // The IDE creates .joe_bottomDiv inside #ide (inside #ideTopSection).
      // We move it to #ideBottomSection so B2J's horizontal drag handle
      // controls the split — giving a large, touch-friendly resize bar.
      requestAnimationFrame(() => {
        const ideDiv         = document.getElementById('ide');
        const bottomDiv      = ideDiv?.querySelector('.joe_bottomDiv');
        const ideBottomSection = document.getElementById('ideBottomSection');
        if (bottomDiv && ideBottomSection) {
          // Remove the IDE's own 4 px vertical slider strip (the .jo_slider
          // that sits at the very top of .joe_bottomDiv) — B2J replaces it.
          const ideInternalSlider = bottomDiv.querySelector(':scope > .jo_slider');
          ideInternalSlider?.remove();

          // Copy theme styles
          copyIdeStylesToBottomSection();

          // Relocate the bottom panel into B2J's section.
          ideBottomSection.appendChild(bottomDiv);

          // Synchronize Monaco theme
          syncMonacoTheme();

          // Let Monaco know its container dimensions changed.
          globalThis.dispatchEvent(new Event('resize'));
        }
      });
    },
    get: function() {
      return this._online_ide_access;
    }
    
  });

  // Re-generate code after every meaningful workspace change.
  // The listener is DEBOUNCED: we wait until the current JS task (and all
  // synchronous workspace events it produces) finishes before running code
  // generation.  Without this, a single block-shape mutation (which fires a
  // burst of removeInput / appendInput / setValue events) would trigger
  // onBlocksChange() for each individual event, and each call would swap
  // workspaces via silentGenerateForClass → load(ws) mid-mutation, creating
  // an endless event→generation→swap→event loop.
  let _codeGenTimer = null;
  let _pendingFieldBlurInput = null;
  workspace.addChangeListener((e) => {
    if (e.isUiEvent || e.type == Blockly.Events.FINISHED_LOADING ||
      workspace.isDragging()) {
      return;
    }
    clearTimeout(_codeGenTimer);
    _codeGenTimer = setTimeout(() => {
      // If a Blockly FieldTextInput editor is currently active (user is typing
      // inside a block's text field), running onBlocksChange() would call
      // load(ws) which rebuilds the workspace DOM and destroys the focused
      // <input>, causing focus loss after every character.
      // Instead, defer code generation until the field editor is dismissed.
      const active = document.activeElement;
      if (active && active.tagName === 'INPUT' && active.closest?.('.blocklyWidgetDiv')) {
        // Attach at most one pending blur handler per active input element.
        // Without this guard, each keystroke can register another blur handler,
        // leading to multiple overlapping onBlocksChange() calls on click-out.
        if (_pendingFieldBlurInput !== active) {
          _pendingFieldBlurInput = active;
          active.addEventListener('blur', () => {
            _pendingFieldBlurInput = null;
            // Avoid running load(ws) while the click/pointer gesture that
            // closed the editor is still in flight.
            runAfterPointerSettles(() => {
              onBlocksChange();
            });
          }, { once: true });
        }
        return;
      }
      onBlocksChange();
    }, 0);
  });

  // Clean up orphaned 'param' variables whenever any block is deleted.
  // compose() handles param cleanup when individual params are removed via the
  // mutator dialog, but deleting an entire method/constructor block bypasses it.
  const METHOD_BLOCK_TYPES = [
    'java_static_method_noreturn', 'java_static_method_return',
    'java_method_noreturn', 'java_method_return',
    'defconstructor',
  ];
  workspace.addChangeListener((e) => {
    if (e.type !== Blockly.Events.BLOCK_DELETE) return;

    // Collect all param names still claimed by surviving method blocks.
    const claimedNames = new Set();
    for (const type of METHOD_BLOCK_TYPES) {
      for (const block of workspace.getBlocksByType(type, true)) {
        for (const name of (block.arguments_ ?? [])) {
          claimedNames.add(name);
        }
      }
    }

    // Delete any 'param' workspace variable not claimed by a surviving block.
    for (const variable of workspace.getVariablesOfType('param')) {
      if (!claimedNames.has(variable.name)) {
        workspace.deleteVariableById(variable.getId());
      }
    }
  });
}


// ---------------------------------------------------------------------------
// Step 2 – Blocks changed  (user edits the Blockly diagram)
// ---------------------------------------------------------------------------

/**
 * Called whenever the Blockly blocks change meaningfully.
 * Clears stale constructor data, regenerates Java code, transforms it,
 * and pushes the result to the online IDE.
 * If the IDE is currently showing a Markdown file, it is switched back to
 * the last active Java file first.
 */
export function onBlocksChange() {
  // Do not re-enter while a background multi-pass generation is in progress.
  if (_batchGenerating) return;

  // If the IDE is showing a .md file, switch it back to the Java file.
  IdeBridge.ensureJavaFileActive();

  IdeBridge.syncClassNameFromIDE();

  // Do not overwrite manually edited Java code.  This guard covers every call
  // site: Blockly events, post-import, post-clone/pull, etc.
  const className = IdeBridge.selected_file_name.replace('.java', '');
  if (!className) return;
  if (className && LocalStorageManager.isJavaModified(className)) {
    BlocklyOverlayManager.show();
    return;
  }

  // ── Pass 0: generate the currently active class ─────────────────────────
  // This populates its callsite hints (e.g. new Child(42)) in localStorage
  // so the background passes below can read them for downstream classes.
  LocalStorageManager.clearConstructors(getClassName());
  LocalStorageManager.clearMethods(getClassName());

  const rawCode = generateCode();
  const modCode = CodeTransformer.transformCode(rawCode);
  IdeBridge.pushCodeToIDE(modCode);

  // ── Background multi-pass: propagate type hints across all other classes ─
  // Pass 1: each other class reads hints written by pass 0 (or older state).
  // Pass 2: classes further down the inheritance chain (e.g. Super) pick up
  //         the super-call hints written by pass 1 (e.g. in Child).
  // After both passes the active class is re-generated so IT benefits too
  // from any hints that were updated during the background passes.
  _batchGenerating = true;
  try {
    const activeClass = getClassName();
    const allConstructors = LocalStorageManager.getAllConstructors() ?? {};
    const otherClasses = Object.keys(allConstructors).filter(
      c => c && c !== activeClass && !LocalStorageManager.isJavaModified(c)
    );

    if (otherClasses.length > 0) {
      const viewport = captureWorkspaceViewport(ws);
      // Pass 1 — propagate from active class outward.
      for (const cls of otherClasses) {
        silentGenerateForClass(cls);
      }
      // Pass 2 — handle indirect chains (A→B→C: B must be done before C).
      for (const cls of otherClasses) {
        silentGenerateForClass(cls);
      }

      // Restore the active class workspace so the user still sees their class.
      IdeBridge.selected_file_name = activeClass + '.java';
      setClassName(activeClass);
      load(ws);
      restoreWorkspaceViewport(ws, viewport);

      // Re-generate the active class now that all downstream hints are fresh.
      LocalStorageManager.clearConstructors(activeClass);
      LocalStorageManager.clearMethods(activeClass);
      const rawCode2 = generateCode();
      const modCode2 = CodeTransformer.transformCode(rawCode2);
      IdeBridge.pushCodeToIDE(modCode2);
    }
  } finally {
    _batchGenerating = false;
  }
}



// ---------------------------------------------------------------------------
// Step 3 – XML loaded from REST backend
// ---------------------------------------------------------------------------

/**
 * Called when the REST backend returns saved XML for the current file.
 * Parses the response, restores the workspace, and triggers code generation.
 * @param {XMLHttpRequest} xhttp - the completed XHR whose response contains
 *   a code-prefix and XML block, separated by "|||||"
 */
function onXmlLoaded(xhttp) {
  const array = xhttp.response.split("|||||", 2);
  // codePrefix from array[0] is unused as it is regenerated in CodeTransformer

  IdeBridge.syncClassNameFromIDE();

  const xml = Blockly.utils.xml.textToDom(array[1]);
  Blockly.getMainWorkspace().clear();
  Blockly.Xml.domToWorkspace(xml, Blockly.getMainWorkspace());

  onBlocksChange();
}


// ---------------------------------------------------------------------------
// Code generation helper
// ---------------------------------------------------------------------------

/**
 * Generates raw Java code from the current Blockly workspace.
 * @returns {string} raw generated Java code (before any transformations)
 */
function generateCode() {
  return javaGenerator.workspaceToCode(ws);
}

function captureWorkspaceViewport(workspace) {
  if (!workspace) return null;
  return {
    scrollX: workspace.scrollX,
    scrollY: workspace.scrollY,
    scale: typeof workspace.getScale === 'function' ? workspace.getScale() : workspace.scale,
  };
}

function restoreWorkspaceViewport(workspace, viewport) {
  if (!workspace || !viewport) return;
  if (typeof workspace.setScale === 'function' && typeof viewport.scale === 'number') {
    workspace.setScale(viewport.scale);
  }
  if (typeof workspace.scroll === 'function') {
    workspace.scroll(viewport.scrollX, viewport.scrollY);
  }
}

// ---------------------------------------------------------------------------
// Background silent generation helper
// ---------------------------------------------------------------------------

/**
 * Silently loads, generates, transforms, and pushes code for an arbitrary
 * class without disturbing the currently visible workspace.
 *
 * The workspace is swapped in with events disabled so no UI repaint or
 * spurious onBlocksChange() calls occur.  selected_file_name is temporarily
 * overwritten so that load() and pushCodeToIDEForClass() target the right
 * storage keys, then restored before returning.
 *
 * @param {string} className  Name of the class to (re)generate (no .java).
 */
function silentGenerateForClass(className) {
  if (!className) return;
  if (LocalStorageManager.isJavaModified(className)) return;

  // Bail out if there is no saved workspace for this class.
  const data = LocalStorageManager.loadWorkspace(className);
  if (!data) return;

  // Redirect load/save to the target class.
  const prevFileName = IdeBridge.selected_file_name;
  IdeBridge.selected_file_name = className + '.java';

  setClassName(className);
  LocalStorageManager.clearConstructors(className);

  // load() internally calls Blockly.Events.disable/enable, so the workspace
  // change listener won't fire and trigger a recursive onBlocksChange().
  // NOTE: clearMethods() is intentionally called AFTER load(), not before.
  // Clearing methods before load would erase this class's method entries from
  // LocalStorage while the workspace is being deserialised.  The method-call
  // FieldDropdown reads LocalStorage during deserialization to populate its
  // option list; if the entries are already gone the dropdown can't validate
  // the stored method name and silently falls back to the first available
  // option (from another class), corrupting the saved workspace.
  load(ws);
  LocalStorageManager.clearMethods(className);

  const rawCode = generateCode();
  const modCode = CodeTransformer.transformCode(rawCode);
  IdeBridge.pushCodeToIDEForClass(className, modCode);

  // Restore the previously selected file name so subsequent calls and the
  // final restore in onBlocksChange() operate on the right class.
  IdeBridge.selected_file_name = prevFileName;
}



// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

init();
setupGitActions();
setupWorkspaceActions();

// Register service worker for installability (best-effort; silent on failure).
// Skip on localhost to avoid Chrome debug reload loops caused by skipWaiting()+clients.claim().
if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw-basic.js').catch(() => {});
  });
}


// ---------------------------------------------------------------------------
// Step 4 – Workspace management (clear / download / upload)
// ---------------------------------------------------------------------------

/**
 * Wires up the three workspace action buttons:
 *  - Reset  – clears the workspace after a confirmation dialog
 *  - Export – downloads the workspace as a .b2j archive
 *  - Import – uploads a previously exported .b2j archive
 */
function setupWorkspaceActions() {
  const clearBtn    = document.getElementById('workspaceClearBtn');
  const downloadBtn = document.getElementById('workspaceDownloadBtn');
  const uploadBtn   = document.getElementById('workspaceUploadBtn');

  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      const confirmed = await GitDialog.showClearConfirm();
      if (!confirmed) return;

      for(var i = 0; i < 2; i++) {
          WorkspaceManager.clearWorkspace(ws);

        // Push freshly generated code (empty template) into the new Main.java.
        onBlocksChange();

        // After clearing, update git button states (clone becomes available again).
        updateGitButtonStates();

      }
    });
  }

  if (downloadBtn) {
    downloadBtn.addEventListener('click', async () => {
      try {
        await WorkspaceManager.downloadWorkspace();
      } catch (err) {
        console.error('Workspace export failed:', err);
        await GitDialog.showMessage('Fehler beim Export', err.message);
      }
    });
  }

  if (uploadBtn) {
    uploadBtn.addEventListener('click', async () => {
      try {
        // Pick + read the zip first (no loading overlay during file picker).
        const counts = await WorkspaceManager.uploadWorkspace(ws, null);

        if (counts === null) return; // user cancelled the file picker

        // After upload, regenerate the code for the active file.
        onBlocksChange();

        // Update git button states: connecting git after import still works.
        updateGitButtonStates();

        const total = counts.json + counts.java + counts.md;
        await GitDialog.showMessage(
          'Import erfolgreich',
          `${total} Datei(en) importiert (${counts.java} Java, ${counts.json} Workspace, ${counts.md} Markdown).`,
        );
      } catch (err) {
        console.error('Workspace import failed:', err);
        await GitDialog.showMessage('Fehler beim Import', err.message);
      }
    });
  }

  // ── Drag-and-drop anywhere on the page ──────────────────────────────────
  WorkspaceManager.setupDragDrop(
    ws,
    async (counts) => {
      onBlocksChange();
      updateGitButtonStates();
      const total = counts.json + counts.java + counts.md;
      await GitDialog.showMessage(
        'Import erfolgreich',
        `${total} Datei(en) importiert (${counts.java} Java, ${counts.json} Workspace, ${counts.md} Markdown).`,
      );
    },
    async (err) => {
      await GitDialog.showMessage('Fehler beim Import', err.message);
    },
  );
}


// ---------------------------------------------------------------------------
// Step 5 – Git integration
// ---------------------------------------------------------------------------

/**
 * Wires up the three git action buttons (clone, pull, commit & push)
 * and restores UI state if a session config already exists.
 */
function setupGitActions() {
  const cloneBtn = document.getElementById('gitCloneBtn');
  const pullBtn  = document.getElementById('gitPullBtn');
  const pushBtn  = document.getElementById('gitPushBtn');

  if (!cloneBtn || !pullBtn || !pushBtn) return;

  updateGitButtonStates();

  cloneBtn.addEventListener('click', handleClone);
  pullBtn.addEventListener('click',  handlePull);
  pushBtn.addEventListener('click',  handleCommitAndPush);

  const infoBtn = document.getElementById('gitInfoBtn');
  if (infoBtn) {
    infoBtn.addEventListener('click', async () => {
      const cfg = GitService.getStoredConfig();
      const info = await GitService.getLatestCommitInfo().catch(() => null);
      await GitDialog.showInfoDialog(cfg?.url ?? null, info?.message ?? null, info?.timestamp ?? null);
    });
  }
}

/** Enables / disables pull & push buttons based on connection state.
 *  Also refreshes the repo URL and latest commit message in the sidebar. */
function updateGitButtonStates() {
  const cloneBtn = document.getElementById('gitCloneBtn');
  const pullBtn  = document.getElementById('gitPullBtn');
  const pushBtn  = document.getElementById('gitPushBtn');
  if (!cloneBtn || !pullBtn || !pushBtn) return;

  const connected = GitService.isConnected();
  pullBtn.disabled = !connected;
  pushBtn.disabled = !connected;

  const infoBtn = document.getElementById('gitInfoBtn');
  if (infoBtn) infoBtn.disabled = !connected;

  cloneBtn.classList.toggle('git-sidebar-btn--connected', connected);
  cloneBtn.title = connected ? 'Verbunden – erneut klonen' : 'Repository klonen';

}


/**
 * Handles the "Clone" flow:
 *  1. Prompt for repository URL.
 *  2. If the URL contains no password, prompt separately.
 *  3. Clone and import files.
 */
async function handleClone() {
  const urlResult = await GitDialog.showCloneDialog();
  if (!urlResult) return;              // user cancelled

  const { url: rawUrl } = urlResult;
  if (!rawUrl.trim()) return;

  // Parse URL to check for embedded credentials.
  const { username, password } = GitService.parseGitUrl(rawUrl);

  let finalPassword = password;
  if (username && !password) {
    const pwResult = await GitDialog.showPasswordDialog(username);
    if (!pwResult) return;             // user cancelled
    finalPassword = pwResult.password;
  }

  const dismiss = GitDialog.showLoading('Klone Repository…');
  try {
    const files = await GitService.clone(rawUrl, finalPassword);
    dismiss();

    // Apply toolbox config from the repo (resets to full toolbox when absent).
    ToolboxConfigManager.applyConfig(files.toolboxConfig, ws);

    // Import Java and Markdown files into the Online-IDE.
    importJavaFilesToIDE({ ...files.java, ...files.md });

    // After importing, prefer displaying a markdown file if one exists.
    // We use fileExplorer.selectFile directly because IdeBridge.fileSelected
    // intentionally ignores .md files (they are view-only panels).
    const ideAccess = globalThis.online_ide_access?.getIDE?.('Java');
    const ideFiles = ideAccess?.getFiles?.() ?? [];
    const mdFile = ideFiles.find(f => f.getName().toLowerCase().endsWith('.md'));
    if (mdFile) {
      const ide = ideAccess.ide;
      const internalFile = mdFile.file ?? mdFile;
      // Select the treeview node so it gets highlighted in the file explorer.
      const node = ide?.fileExplorer?.treeview?.nodes?.find(n => n.externalObject === internalFile);
      if (node) ide.fileExplorer.treeview.selectNodeAndSetFocus(node, false);
      ide?.fileExplorer?.selectFile?.(internalFile);

      // Load the first Java file's Blockly workspace without switching the IDE
      // view away from the markdown file.
      const firstJavaFile = ideFiles.find(f => f.getName().toLowerCase().endsWith('.java'));
      if (firstJavaFile) {
        IdeBridge.selected_file_name = firstJavaFile.getName();
        IdeBridge.last_java_file_name = firstJavaFile.getName();
        IdeBridge.syncClassNameFromIDE();
        load(ws);
      }
    } else if (!IdeBridge.selected_file_name) {
      if (ideFiles.length > 0) {
        IdeBridge.fileSelected(ideFiles[0].getName());
      }
    } else {
      load(ws);
      onBlocksChange();
    }

    updateGitButtonStates();

    const fileCount = Object.keys(files.json).length + Object.keys(files.java).length + Object.keys(files.md).length;
    await GitDialog.showMessage(
      'Erfolgreich geklont',
      `${fileCount} Datei(en) importiert.`,
    );
  } catch (err) {
    dismiss();
    console.error('Git clone failed:', err);
    await GitDialog.showMessage('Fehler beim Klonen', err.message);
  }
}

/**
 * Ensures that git credentials are available.  The password is only kept in
 * memory, so after a page reload the repo URL is still known but the password
 * is not; in that case the user is prompted for it.
 *
 * @returns {Promise<boolean>} false when the user cancels the password dialog
 */
async function ensureCredentials() {
  if (GitService.hasSessionCredentials()) return true;  // already have password

  const cfg = GitService.getStoredConfig();
  if (!cfg) return false;  // no repo known at all

  // Page was reloaded — ask for password.
  const pwResult = await GitDialog.showPasswordDialog(cfg.username);
  if (!pwResult) return false;  // user cancelled

  GitService._storeConfig(cfg.url, cfg.username, pwResult.password);
  return true;
}

/**
 * Drops the remembered password when the server rejected it, so that a typo
 * can be corrected on the next attempt.
 */
function forgetRejectedPassword(err) {
  if ([401, 403].includes(err?.data?.statusCode)) GitService.forgetPassword();
}

/**
 * Handles the "Pull" flow.
 */
async function handlePull() {
  if (!await ensureCredentials()) return;

  const dismiss = GitDialog.showLoading('Lade Änderungen…');
  try {
    const files = await GitService.pull();
    dismiss();

    // Apply toolbox config from the repo (resets to full toolbox when absent).
    ToolboxConfigManager.applyConfig(files.toolboxConfig, ws);

    importJavaFilesToIDE({ ...files.java, ...files.md });

    if (IdeBridge.selected_file_name) {
      load(ws);
      onBlocksChange();
    }

    updateGitButtonStates();

    const fileCount = Object.keys(files.json).length + Object.keys(files.java).length + Object.keys(files.md).length;
    await GitDialog.showMessage(
      'Pull erfolgreich',
      `${fileCount} Datei(en) aktualisiert.`,
    );
  } catch (err) {
    dismiss();
    forgetRejectedPassword(err);
    console.error('Git pull failed:', err);
    await GitDialog.showMessage('Fehler beim Pull', err.message);
  }
}

/**
 * Handles the "Commit & Push" flow.
 */
async function handleCommitAndPush() {
  if (!await ensureCredentials()) return;

  const commitResult = await GitDialog.showCommitDialog();
  if (!commitResult) return;

  // Detect top-level Java code (code outside any class definition)
  const topLevelCodeInfos = GitService.getTopLevelCodeInfo();
  let stripTopLevelCode = false;
  if (topLevelCodeInfos.length > 0) {
    const choice = await GitDialog.showTopLevelCodeWarningDialog(topLevelCodeInfos);
    if (choice === null) return;          // user cancelled
    stripTopLevelCode = (choice === 'strip');
  }

  const dismiss = GitDialog.showLoading('Committe und pushe…');
  try {
    await GitService.commitAndPush(commitResult.message, { stripTopLevelCode });
    dismiss();
    updateGitButtonStates();
    await GitDialog.showMessage('Push erfolgreich', 'Änderungen wurden gepusht.');
  } catch (err) {
    dismiss();
    forgetRejectedPassword(err);
    console.error('Git commit & push failed:', err);
    await GitDialog.showMessage('Fehler beim Push', err.message);
  }
}

/**
 * Pushes Java file contents from a git clone/pull into the Online-IDE.
 * Updates existing files via setText() and creates new files that don't
 * exist yet using the IDE's internal addFile / fileExplorer API.
 * @param {Object<string,string>} javaFiles – { 'Main.java': 'code…', … }
 */
function importJavaFilesToIDE(javaFiles) {
  const ideAccess = globalThis.online_ide_access?.getIDE?.('Java');
  if (!ideAccess) return;

  const ideFiles = ideAccess.getFiles();
  const pulledNames = new Set(Object.keys(javaFiles));
  let structureChanged = false;

  // ── Remove IDE files that no longer exist in the repo ─────────────────
  for (const ideFile of ideFiles) {
    const name = ideFile.getName();
    if ((name.endsWith('.java') || name.endsWith('.md')) && !pulledNames.has(name)) {
      const ide = ideAccess.ide;
      // ideFile wraps the internal file object; access it via .file
      const internalFile = ideFile.file ?? ideFile;
      if (ide?.removeFile) {
        ide.removeFile(internalFile);
      }
      if (ide?.fileExplorer?.removeFile) {
        ide.fileExplorer.removeFile(internalFile);
      }
      // Also clean up the corresponding Blockly workspace from localStorage.
      if (name.endsWith('.java')) IdeBridge.fileDeleted(name);
      structureChanged = true;
      console.log(`Git: Datei „${name}" aus IDE entfernt.`);
    }
  }

  // ── Create / update files from the repo ───────────────────────────────
  // Re-fetch the file list after possible deletions.
  const currentIdeFiles = ideAccess.getFiles();

  for (const [fileName, content] of Object.entries(javaFiles)) {
    const match = currentIdeFiles.find(f => f.getName() === fileName);
    if (match) {
      match.setText(content);
    } else {
      // The external API doesn't expose createFile, but the internal
      // embedded IDE object provides addFile({title, text}) and its
      // fileExplorer can register the new node in the treeview.
      const ide = ideAccess.ide;
      if (ide?.addFile) {
        const file = ide.addFile({ title: fileName, text: content });
        if (ide.fileExplorer?.addFile) {
          ide.fileExplorer.addFile(file);
        }
        structureChanged = true;
        console.log(`Git: Datei „${fileName}" in IDE angelegt.`);
      } else {
        console.warn(
          `Git: Datei „${fileName}" existiert nicht in der IDE – ` +
          'bitte manuell anlegen und erneut pullen.',
        );
      }
    }
  }

  // If we created or removed files, tell the compiler so it picks up
  // the changes immediately.
  if (structureChanged) {
    const ide = ideAccess.ide;
    ide?.getCompiler?.()?.triggerCompile?.();
  }
}
