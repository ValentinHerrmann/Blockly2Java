import path from 'path';
import { pathToFileURL } from 'url';

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'blockly/core' || specifier === 'blockly') {
    return {
      shortCircuit: true,
      url: 'virtual:blockly-core'
    };
  }

  if (specifier === 'blockly/javascript.js' || specifier === 'blockly/javascript') {
    return {
      shortCircuit: true,
      url: 'virtual:blockly-javascript'
    };
  }

  // The plugins are CommonJS bundles whose named exports Node cannot detect.
  if (specifier === '@blockly/field-colour' || specifier === '@blockly/field-multilineinput') {
    return {
      shortCircuit: true,
      url: 'virtual:' + specifier
    };
  }

  if (specifier.startsWith('.') || specifier.startsWith('/')) {
    const ext = path.extname(specifier);
    if (!ext) {
      return nextResolve(specifier + '.js', context);
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === 'virtual:blockly-core') {
    const realPath = path.resolve('node_modules/blockly/core.js');
    const fileUrl = pathToFileURL(realPath).href;
    return {
      shortCircuit: true,
      format: 'module',
      source: `
        import Blockly from '${fileUrl}';
        export default Blockly;
        export const {
          ALIGN_CENTRE, ALIGN_LEFT, ALIGN_RIGHT, ASTNode, BasicCursor, Block, BlockDragger,
          BlockSvg, Blocks, Bubble, BubbleDragger, COLLAPSED_FIELD_NAME, COLLAPSED_INPUT_NAME,
          COLLAPSE_CHARS, CodeGenerator, CollapsibleToolboxCategory, ComponentManager,
          Connection, ConnectionChecker, ConnectionDB, ConnectionType, ContextMenu,
          ContextMenuItems, ContextMenuRegistry, Css, Cursor, DELETE_VARIABLE_ID, DRAG_STACK,
          DUMMY_INPUT, DeleteArea, DragTarget, DropDownDiv, Events, Extensions, Field,
          FieldAngle, FieldCheckbox, FieldColour, FieldDropdown, FieldImage, FieldLabel,
          FieldLabelSerializable, FieldMultilineInput, FieldNumber, FieldTextInput, FieldVariable,
          Flyout, FlyoutButton, FlyoutMetricsManager, Generator, Gesture, Grid, HorizontalFlyout,
          INPUT_VALUE, Input, InsertionMarkerManager, Marker, MarkerManager, Menu, MenuItem,
          MetricsManager, Msg, NEXT_STATEMENT, Names, OPPOSITE_TYPE, OUTPUT_VALUE, Options,
          PREVIOUS_STATEMENT, PROCEDURE_CATEGORY_NAME, Procedures, RENAME_VARIABLE_ID,
          RenderedConnection, Scrollbar, ScrollbarPair, ShortcutItems, ShortcutRegistry,
          TOOLBOX_AT_BOTTOM, TOOLBOX_AT_LEFT, TOOLBOX_AT_RIGHT, TOOLBOX_AT_TOP, TabNavigateCursor,
          Theme, ThemeManager, Themes, Toolbox, ToolboxCategory, ToolboxItem, ToolboxSeparator,
          Tooltip, Touch, Trashcan, UnattachedFieldError, VARIABLE_CATEGORY_NAME,
          VARIABLE_DYNAMIC_CATEGORY_NAME, VERSION, VariableMap, VariableModel, Variables,
          VariablesDynamic, VerticalFlyout, WidgetDiv, Workspace, WorkspaceAudio, WorkspaceComment,
          WorkspaceCommentSvg, WorkspaceDragger, WorkspaceSvg, Xml, ZoomControls, blockAnimations,
          blockRendering, browserEvents, bubbles, bumpObjects, clipboard, common, config,
          connectionTypes, constants, defineBlocksWithJsonArray, dialog, fieldRegistry, geras,
          getMainWorkspace, getSelected, hasBubble, hideChaff, icons, inject, inputTypes, inputs,
          isCopyable, isIcon, isObservable, isPaster, isSerializable, isVariableBackedParameterModel,
          minimalist, procedures, registry, renderManagement, serialization, setLocale,
          setParentContainer, svgResize, thrasos, uiPosition, utils, zelos, __namespace__
        } = Blockly;
      `
    };
  }

  if (url === 'virtual:blockly-javascript') {
    const realPath = path.resolve('node_modules/blockly/javascript.js');
    const fileUrl = pathToFileURL(realPath).href;
    return {
      shortCircuit: true,
      format: 'module',
      source: `
        import pkg from '${fileUrl}';
        export const javascriptGenerator = pkg;
        export default pkg;
      `
    };
  }

  if (url.startsWith('virtual:@blockly/')) {
    const pkgPath = path.resolve('node_modules', url.slice('virtual:'.length), 'dist/index.js');
    return {
      shortCircuit: true,
      format: 'module',
      source: `
        import pkg from '${pathToFileURL(pkgPath).href}';
        export const { installAllBlocks } = pkg;
      `
    };
  }

  if (url.endsWith('.json')) {
    context.importAttributes = { ...context.importAttributes, type: 'json' };
  }
  return nextLoad(url, context);
}
