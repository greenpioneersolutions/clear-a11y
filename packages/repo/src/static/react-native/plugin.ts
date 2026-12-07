import type { ESLint, Rule } from 'eslint';
import type { AstNode } from '../element.js';

/**
 * A small in-repo ESLint plugin with React Native accessibility-prop rules. It reads the JSX AST
 * only (no type information, no repo code), and runs under our fixed lint config like jsx-a11y.
 * Rule ids are `react-native/<rule>`; findings use `repo/react-native/<rule>`.
 */

/** React Native components that make their content pressable. */
export const PRESSABLE_COMPONENTS: readonly string[] = [
  'Pressable',
  'TouchableOpacity',
  'TouchableHighlight',
  'TouchableWithoutFeedback',
  'TouchableNativeFeedback',
];

/** React Native image components. */
export const IMAGE_COMPONENTS: readonly string[] = ['Image', 'ImageBackground'];

const ROLE_PROPS = ['accessibilityRole', 'role'];
const LABEL_PROPS = [
  'accessibilityLabel',
  'aria-label',
  'accessibilityLabelledBy',
  'aria-labelledby',
];
const IMAGE_LABEL_PROPS = ['alt', ...LABEL_PROPS];

/** @expo/vector-icons families whose names don't end in "Icon" or "Icons". */
const ICON_FAMILIES = new Set([
  'AntDesign',
  'Entypo',
  'Feather',
  'FontAwesome',
  'FontAwesome5',
  'FontAwesome6',
  'Fontisto',
  'Foundation',
  'Ionicons',
  'Octicons',
  'Zocial',
]);

/** Name segments of a JSX element name: `<A.B.C>` -> ["A", "B", "C"]. */
export function nameSegments(name: AstNode | null | undefined): string[] {
  if (!name) return [];
  switch (name.type) {
    case 'JSXIdentifier':
      return [String(name.name)];
    case 'JSXMemberExpression':
      return [...nameSegments(name.object as AstNode), ...nameSegments(name.property as AstNode)];
    case 'JSXNamespacedName':
      return [`${String(name.namespace?.name)}:${String(name.name?.name)}`];
    default:
      return [];
  }
}

/** Last name segment of an opening element: `<Animated.Image>` -> "Image". */
const baseName = (opening: AstNode): string => nameSegments(opening.name as AstNode).at(-1) ?? '';

/** Image-like content: images, icons and SVGs (names as commonly written in React Native apps). */
function isIconLike(opening: AstNode): boolean {
  const segments = nameSegments(opening.name as AstNode);
  const base = segments.at(-1) ?? '';
  return (
    IMAGE_COMPONENTS.includes(base) ||
    ICON_FAMILIES.has(base) ||
    /Icons?$/.test(base) ||
    base.startsWith('Svg') ||
    base.endsWith('Svg') ||
    segments.includes('Svg')
  );
}

/** Text-like content: `<Text>`, `<ThemedText>`, `<ButtonText>`. */
const isTextLike = (opening: AstNode): boolean => /Text$/.test(baseName(opening));

/** The prop value is an expression we can't evaluate. */
const COMPUTED: unique symbol = Symbol('computed');

/** A literal prop value; `true` for a bare prop; `null` for `{null}`/`{undefined}`; or COMPUTED. */
type PropValue = string | number | boolean | null | typeof COMPUTED;

function findProp(opening: AstNode, name: string): AstNode | undefined {
  for (const attr of (opening.attributes ?? []) as AstNode[])
    if (
      attr.type === 'JSXAttribute' &&
      attr.name?.type === 'JSXIdentifier' &&
      attr.name.name === name
    )
      return attr;
  return undefined;
}

/** The value of a prop, or undefined when the element doesn't have it. */
function propValue(opening: AstNode, name: string): PropValue | undefined {
  const attr = findProp(opening, name);
  if (!attr) return undefined;
  const value = attr.value as AstNode | null | undefined;
  if (!value) return true;
  if (value.type === 'Literal') return typeof value.value === 'string' ? value.value : COMPUTED;
  if (value.type !== 'JSXExpressionContainer') return COMPUTED;
  const e = value.expression as AstNode;
  if (e.type === 'JSXEmptyExpression') return null;
  if (e.type === 'Identifier' && e.name === 'undefined') return null;
  if (e.type === 'Literal') {
    const v: unknown = e.value;
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
      return v;
    return COMPUTED;
  }
  if (e.type === 'TemplateLiteral' && (e.expressions as unknown[]).length === 0)
    return String((e.quasis as AstNode[])[0]?.value?.cooked ?? '');
  return COMPUTED;
}

/** The element sets at least one of `names` to something (not empty, null, undefined or false). */
function hasAnyProp(opening: AstNode, names: readonly string[]): boolean {
  return names.some((name) => {
    const v = propValue(opening, name);
    if (v === undefined || v === null || v === false) return false;
    return typeof v !== 'string' || v.trim() !== '';
  });
}

/** A pressable component with an onPress handler that screen readers can reach. */
function isPressableTarget(opening: AstNode): boolean {
  return (
    PRESSABLE_COMPONENTS.includes(baseName(opening)) &&
    hasAnyProp(opening, ['onPress']) &&
    // accessible={false} hides the element from screen readers: a different problem.
    propValue(opening, 'accessible') !== false
  );
}

/**
 * What a pressable's children give a screen reader: real text (or something labelled), only
 * icons/images, nothing at all, or something we can't see statically (props, render functions,
 * custom components).
 */
export type ContentKind = 'text' | 'unknown' | 'icon' | 'empty';

const RANK: Record<ContentKind, number> = { text: 3, unknown: 2, icon: 1, empty: 0 };
const strongest = (kinds: readonly ContentKind[]): ContentKind =>
  kinds.reduce<ContentKind>((a, b) => (RANK[b] > RANK[a] ? b : a), 'empty');

function expressionContent(e: AstNode | null | undefined): ContentKind {
  if (!e) return 'empty';
  switch (e.type) {
    case 'JSXEmptyExpression':
      return 'empty';
    case 'JSXElement':
    case 'JSXFragment':
      return childContent(e);
    case 'Literal':
      if (typeof e.value === 'string') return e.value.trim() ? 'text' : 'empty';
      if (typeof e.value === 'number') return 'text';
      return e.value === null || typeof e.value === 'boolean' ? 'empty' : 'unknown';
    case 'TemplateLiteral':
      return 'text';
    case 'Identifier':
      return e.name === 'undefined' ? 'empty' : 'unknown';
    case 'ConditionalExpression':
      return strongest([
        expressionContent(e.consequent as AstNode),
        expressionContent(e.alternate as AstNode),
      ]);
    case 'LogicalExpression':
      // `cond && <Icon />`: the left side is a condition. `a || b` / `a ?? b` may render either.
      return e.operator === '&&'
        ? expressionContent(e.right as AstNode)
        : strongest([expressionContent(e.left as AstNode), expressionContent(e.right as AstNode)]);
    default:
      return 'unknown';
  }
}

/** Content of one JSX child node. */
function childContent(node: AstNode): ContentKind {
  switch (node.type) {
    case 'JSXText':
      return String(node.value).trim() ? 'text' : 'empty';
    case 'JSXExpressionContainer':
      return expressionContent(node.expression as AstNode);
    case 'JSXFragment':
      return childrenContent((node.children ?? []) as AstNode[]);
    case 'JSXElement': {
      const opening = node.openingElement as AstNode;
      if (isTextLike(opening)) return 'text';
      const children = (node.children ?? []) as AstNode[];
      if (isIconLike(opening)) {
        if (hasAnyProp(opening, IMAGE_LABEL_PROPS)) return 'text';
        // An ImageBackground draws its children (often text) over the image; an Svg's children
        // are shapes.
        return baseName(opening) === 'ImageBackground'
          ? strongest(['icon', childrenContent(children)])
          : 'icon';
      }
      if (children.length > 0) return childrenContent(children);
      // An empty View draws nothing to read; any other childless component may render text.
      return baseName(opening) === 'View' ? 'empty' : 'unknown';
    }
    default:
      return 'unknown';
  }
}

/** Content of a list of JSX children: the strongest of them. */
export function childrenContent(children: readonly AstNode[]): ContentKind {
  return strongest(children.map(childContent));
}

const pressableRole: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Pressable and Touchable* elements with onPress must have an accessibilityRole (or role).',
    },
    schema: [],
    messages: {
      missingRole:
        '<{{name}}> has onPress but no accessibilityRole or role, so screen readers do not announce what kind of control it is.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node: Rule.Node) {
        const opening = node as unknown as AstNode;
        if (!isPressableTarget(opening) || hasAnyProp(opening, ROLE_PROPS)) return;
        context.report({ node, messageId: 'missingRole', data: { name: baseName(opening) } });
      },
    };
  },
};

const pressableLabel: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Pressable and Touchable* elements with onPress and only icon or image content must have an accessibilityLabel.',
    },
    schema: [],
    messages: {
      missingLabel:
        '<{{name}}> has onPress and no text inside, but no accessibilityLabel or aria-label, so screen readers have no name to announce.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node: Rule.Node) {
        const opening = node as unknown as AstNode;
        if (!isPressableTarget(opening) || hasAnyProp(opening, LABEL_PROPS)) return;
        const element = opening.parent as AstNode | null | undefined;
        const content = childrenContent((element?.children ?? []) as AstNode[]);
        if (content !== 'icon' && content !== 'empty') return;
        context.report({ node, messageId: 'missingLabel', data: { name: baseName(opening) } });
      },
    };
  },
};

const imageLabel: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Images marked accessible must have an accessibilityLabel (or alt).',
    },
    schema: [],
    messages: {
      missingLabel:
        '<{{name}}> is accessible, so screen readers stop on it, but it has no accessibilityLabel, alt or aria-label.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node: Rule.Node) {
        const opening = node as unknown as AstNode;
        if (!IMAGE_COMPONENTS.includes(baseName(opening))) return;
        if (propValue(opening, 'accessible') !== true) return;
        if (hasAnyProp(opening, IMAGE_LABEL_PROPS)) return;
        context.report({ node, messageId: 'missingLabel', data: { name: baseName(opening) } });
      },
    };
  },
};

/** The plugin, registered under the `react-native` prefix in our fixed lint config. */
export const reactNativePlugin: ESLint.Plugin = {
  meta: { name: 'clear-a11y-react-native' },
  rules: {
    'pressable-role': pressableRole,
    'pressable-label': pressableLabel,
    'image-label': imageLabel,
  },
};
