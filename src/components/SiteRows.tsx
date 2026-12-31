import { Pressable, Text, View } from 'react-native';
import type { SiteCandidate } from '../sites/contracts';
import { colors } from '../theme';

export function SiteRows({ items, choose }: { items: SiteCandidate[]; choose(item: SiteCandidate): void }) {
  return <View>
    {items.map((item, i) => <Pressable key={i} accessibilityRole="button"
      style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => choose(item)}>
      <Text style={{ color: colors.ink, fontSize: 16 }}>{item.siteName}</Text>
      {!!item.location && <Text style={{ color: colors.meta }}>{item.location}</Text>}
    </Pressable>)}
  </View>;
}
