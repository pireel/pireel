import { isComponentPropertyRows, isComponentPropertyScalar } from './component-property-input';
import { kitComponents } from './kit-templates';
import { LOOK_TEMPLATE_PREFIX, type DocumentLook } from './look';
import { blockPropsSchema, componentPropsJsonSchema, parseComponentProps, pruneComponentProps, resolveComponentProps } from './component-props';

export interface ComponentSchemaView {
  source: 'kit' | 'manifest' | 'look';
  schema: { type?: string; properties?: Record<string, Record<string, unknown>>; required?: string[] };
  values: Record<string, unknown>;
}

export type ComponentValueType = 'color' | 'font' | 'select' | 'number' | 'boolean' | 'text' | 'rows';

type BlockLike = { templateId: string; slots: Record<string, unknown> };
type KitDef = { jsonSchema: Record<string, unknown>; defaults: Record<string, unknown>; parse?: (props: unknown) => Record<string, unknown> };

function kitDefinition(templateId: string): KitDef | null {
  if (!templateId.startsWith('kit:')) return null;
  return (kitComponents as Record<string, KitDef>)[templateId.slice(4)] ?? null;
}

function storedProps(block: BlockLike): Record<string, unknown> {
  const props = block.slots.props;
  return props && typeof props === 'object' && !Array.isArray(props) ? (props as Record<string, unknown>) : {};
}

function lookPieceSchema(block: BlockLike, look: DocumentLook | undefined): ComponentSchemaView['schema'] | null {
  if (!block.templateId.startsWith(LOOK_TEMPLATE_PREFIX)) return null;
  const schema = look?.pieces[block.templateId.slice(LOOK_TEMPLATE_PREFIX.length)]?.propsSchema as ComponentSchemaView['schema'] | undefined;
  return schema?.properties && Object.keys(schema.properties).length ? schema : null;
}

export function componentSchemaOf(block: BlockLike, look?: DocumentLook): ComponentSchemaView | null {
  const piece = lookPieceSchema(block, look);
  if (piece) {
    const defaults = Object.fromEntries(Object.entries(piece.properties!).flatMap(([key, field]) => ('default' in field ? [[key, field.default]] : [])));
    return { source: 'look', schema: piece, values: { ...defaults, ...storedProps(block) } };
  }
  const kit = kitDefinition(block.templateId);
  if (kit) return { source: 'kit', schema: kit.jsonSchema as ComponentSchemaView['schema'], values: { ...kit.defaults, ...storedProps(block) } };
  if (block.templateId !== 'custom') return null;
  const specs = parseComponentProps(blockPropsSchema(block)).specs;
  if (!specs.length) return null;
  return { source: 'manifest', schema: componentPropsJsonSchema(specs), values: resolveComponentProps(specs, block.slots.props) };
}

export function applyComponentValues(block: BlockLike, next: Record<string, unknown>, look?: DocumentLook): Record<string, unknown> | null {
  const view = componentSchemaOf(block, look);
  if (!view) return null;
  const { props: _previous, ...rest } = block.slots;
  if (view.source === 'look') return { ...rest, props: { ...storedProps(block), ...next } };
  if (view.source === 'kit') {
    const kit = kitDefinition(block.templateId)!;
    const merged = { ...view.values, ...next };
    return { ...rest, props: kit.parse ? kit.parse(merged) : merged };
  }
  const props = pruneComponentProps(blockPropsSchema(block), { ...view.values, ...next });
  return props ? { ...rest, props } : rest;
}

function typeOf(field: Record<string, unknown>): ComponentValueType {
  if (Array.isArray(field.enum)) return 'select';
  if (field.type === 'boolean') return 'boolean';
  if (field.type === 'number' || field.type === 'integer') return 'number';
  if (field.type === 'array') return 'rows';
  if (field.format === 'color') return 'color';
  if (field.format === 'font') return 'font';
  return 'text';
}

export function componentValuesView(view: ComponentSchemaView): Array<{ key: string; type: ComponentValueType; value: unknown }> {
  return Object.entries(view.schema.properties ?? {}).map(([key, field]) => ({ key, type: typeOf(field), value: view.values[key] }));
}

export function blockPropsReadback(block: BlockLike, look?: DocumentLook): { props?: { schema: ComponentSchemaView['schema']; values: ReturnType<typeof componentValuesView> } } {
  const view = componentSchemaOf(block, look);
  return view ? { props: { schema: view.schema, values: componentValuesView(view) } } : {};
}

export function componentPropertyInputError(view: ComponentSchemaView, requested: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(requested)) {
    const field = view.schema.properties?.[key];
    if (view.source !== 'manifest' && field?.type === 'array') {
      if (!isComponentPropertyRows(value)) return `invalid property ${key}: expected bounded rows of scalar fields`;
    } else if (!isComponentPropertyScalar(value)) {
      return `invalid property ${key}: expected a string, finite number or boolean`;
    }
  }
  return null;
}
