import { createElement } from 'react';
import { Platform, View } from 'react-native';
import { SvgXml } from 'react-native-svg';

/** Draws a design page. On the web the browser draws the very same SVG that is exported (shadows, filters, curved text); on phones react-native-svg does. */
export function SvgView({ xml, width, height, thumb }: { xml: string; width: number; height: number; thumb?: boolean }) {
  if (Platform.OS === 'web' && thumb) return <View pointerEvents="none" style={{ width, height }}>{createElement('img', { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`, alt: '', width, height, style: { width, height, display: 'block' } })}</View>;
  if (Platform.OS === 'web') return <View pointerEvents="none" style={{ width, height }}>{createElement('div', { style: { width, height, lineHeight: 0 }, 'aria-hidden': true, dangerouslySetInnerHTML: { __html: xml.replace(/^<svg /, `<svg style="width:${width}px;height:${height}px;display:block" `) } })}</View>;
  return <SvgXml xml={xml} width={width} height={height} pointerEvents="none" />;
}
