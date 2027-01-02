// What a thing is, line by line, and what it is worth, in three boxes. Tapping one opens it right there.
import { categoryName, pricesFromEstimate, type Category, type MyItem } from '@storage/api';
import { conditionInfo, formatCents, makeText, tagText, type ThingTag } from '@storage/core';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { CategoryChoices, KindChoices } from '@/components/category-field';
import { ConditionField } from '@/components/condition-field';
import { DoneLine, FactInput, FactLine } from '@/components/fact-line';
import { PriceField } from '@/components/price-field';
import { ThingTags } from '@/components/thing-tags';
import { type } from '@/lib/fonts';
import type { useItemDetails } from '@/lib/item-details';
import { themedStyles } from '@/lib/theme';

type Details = ReturnType<typeof useItemDetails>;
/** The one thing on the page that is open to be changed. */
export type Part =
  | 'name'
  | 'category'
  | 'make'
  | 'color'
  | 'condition'
  | 'marks'
  | 'notes'
  | 'tags'
  | 'new'
  | 'asking'
  | 'lowest'
  | 'serial number'
  | 'bought'
  | 'receipts';
type Opening = {
  open?: Part;
  onOpen: (part?: Part) => void;
  /** Whether what was typed is saved. */
  status: ReactNode;
};

/** To read only. What is not known is left out. */
export function ThingFactsToRead({ item, categories }: { item: MyItem; categories: Category[] }) {
  const facts: [string, string | null | undefined][] = [
    ['Category', categoryName(categories, item.category, item.kind)],
    [
      'Brand and model',
      makeText({ brand: item.brand ?? undefined, model: item.model ?? undefined }),
    ],
    ['Colour', item.color],
    ['Condition', item.condition && conditionInfo(item.condition).label],
    ['Marks and faults', item.condition_note],
    ['Notes', item.description],
    ['Tags', tagText(item.tags)],
    ['Buy it new', item.replacement_cost ? formatCents(item.replacement_cost) : null],
  ];
  return facts
    .filter(([, value]) => value)
    .map(([label, value]) => <FactLine key={label} label={label} value={value} />);
}

export function ThingFacts({
  item,
  details,
  categories,
  own,
  onTag,
  tagProblem,
  open,
  onOpen,
  status,
}: Opening & {
  item: MyItem;
  details: Details;
  categories: Category[];
  own: boolean;
  onTag: (tag: ThingTag) => void;
  tagProblem?: ReactNode;
}) {
  const line = (part: Part) => ({
    open: open === part,
    onPress: () => onOpen(open === part ? undefined : part),
  });
  const done = <DoneLine status={status} onDone={() => onOpen()} />;
  const category = categories.find((c) => c.slug === details.category);
  const make = makeText({
    brand: details.brand.trim() || undefined,
    model: details.model.trim() || undefined,
  });
  return (
    <View>
      {/* Once we have checked it for the shop, what we found stands. */}
      {item.listed_at ? (
        <>
          {category && (
            <FactLine
              label="Category"
              value={categoryName(categories, details.category, details.kind)}
            />
          )}
          {make !== '' && <FactLine label="Brand and model" value={make} />}
          {!!item.color && <FactLine label="Colour" value={item.color} />}
          {item.condition && (
            <FactLine label="Condition" value={conditionInfo(item.condition).label} />
          )}
          {!!item.condition_note && (
            <FactLine label="Marks and faults" value={item.condition_note} />
          )}
        </>
      ) : (
        <>
          <FactLine
            label="Category"
            value={categoryName(categories, details.category, details.kind)}
            {...line('category')}
          >
            <CategoryChoices
              categories={categories}
              value={details.category}
              onChange={details.change}
            />
            {!!category?.kinds.length && <SmallHeading>What kind?</SmallHeading>}
            <KindChoices category={category} kind={details.kind} onChange={details.change} />
            {done}
          </FactLine>
          <FactLine label="Brand and model" value={make} {...line('make')}>
            <FactInput
              label="Brand"
              showLabel
              autoFocus
              value={details.brand}
              onChangeText={(brand) => details.change({ brand })}
              maxLength={60}
              placeholder="If it has one"
            />
            <FactInput
              label="Model"
              showLabel
              value={details.model}
              onChangeText={(model) => details.change({ model })}
              maxLength={80}
              placeholder="If you know it"
            />
            {done}
          </FactLine>
          <FactLine label="Colour" value={details.color.trim()} {...line('color')}>
            <FactInput
              label="Colour"
              autoFocus
              value={details.color}
              onChangeText={(color) => details.change({ color })}
              maxLength={60}
              placeholder="Such as red and grey"
            />
            {done}
          </FactLine>
          <FactLine
            label="Condition"
            value={details.condition && conditionInfo(details.condition).label}
            {...line('condition')}
          >
            <ConditionField
              bare
              value={details.condition}
              onChange={(condition) => details.change({ condition })}
            />
            {done}
          </FactLine>
          <FactLine
            label="Marks and faults"
            value={details.conditionNote.trim()}
            {...line('marks')}
          >
            <FactInput
              label="Marks and faults"
              autoFocus
              multiline
              value={details.conditionNote}
              onChangeText={(conditionNote) => details.change({ conditionNote })}
              maxLength={500}
              placeholder="Scratches, dents, missing parts"
            />
            {done}
          </FactLine>
        </>
      )}
      <FactLine label="Notes" value={details.description.trim()} {...line('notes')}>
        <FactInput
          label={own ? 'Notes' : 'Notes for buyers'}
          autoFocus
          multiline
          value={details.description}
          onChangeText={(description) => details.change({ description })}
          maxLength={2000}
          placeholder={
            own ? 'Size, age, anything to remember' : 'Size, age, anything a buyer should know'
          }
        />
        {done}
      </FactLine>
      <FactLine label="Tags" value={tagText(item.tags)} {...line('tags')}>
        <ThingTags on={item.tags} onToggle={onTag} />
        {tagProblem}
        <DoneLine onDone={() => onOpen()} />
      </FactLine>
    </View>
  );
}

export function ThingWorth({
  item,
  details,
  least,
  own,
  onAsking,
  onLowest,
  open,
  onOpen,
  status,
}: Opening & {
  item: MyItem;
  details: Details;
  /** The least we sell it for. */
  least: number;
  own: boolean;
  /** They typed one: it is offered when they put it up for sale. */
  onAsking: (cents: number) => void;
  onLowest: (cents: number) => void;
}) {
  const styles = useStyles();
  const { replacementCost, askingPrice, lowestPrice } = details;
  const estimated = pricesFromEstimate(item.estimated_value, least);
  const lowest =
    lowestPrice != null && askingPrice != null ? Math.min(lowestPrice, askingPrice) : lowestPrice;
  const lowestGuess = estimated && Math.min(estimated.floorPrice, askingPrice ?? Infinity);
  // While it is for sale, its prices are changed where it is for sale.
  const prices = !item.listed_at && item.status !== 'for_sale';
  const guessing = prices && !!estimated && (askingPrice == null || lowestPrice == null);
  const box = (part: Part, label: string, value: number | null, guess?: number | null) => (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={value == null && guess != null ? 'Our guess' : undefined}
      aria-expanded={open === part}
      onPress={() => onOpen(open === part ? undefined : part)}
      style={({ pressed }) => [
        styles.box,
        open === part && styles.boxOpen,
        pressed && { opacity: 0.85 },
      ]}
    >
      <Text style={styles.boxLabel}>{label}</Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.price, value == null && (guess != null ? styles.guess : styles.add)]}
      >
        {value != null ? formatCents(value) : guess != null ? formatCents(guess) : 'Add'}
      </Text>
    </Pressable>
  );
  const done = <DoneLine status={status} onDone={() => onOpen()} />;
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {box('new', 'Buy it new', replacementCost)}
        {prices && box('asking', 'Ask for it', askingPrice, estimated?.listPrice)}
        {prices && box('lowest', 'Lowest', lowest, lowestGuess)}
      </View>
      {open === 'new' && (
        <>
          <PriceField
            label="What it would cost to buy it again, new"
            value={replacementCost}
            optional
            autoFocus
            onChange={(cents) => details.change({ replacementCost: cents })}
          />
          <Text style={styles.hint}>Buyers never see this.</Text>
          {done}
        </>
      )}
      {prices && open === 'asking' && (
        <>
          <PriceField
            label="What you would ask for it"
            value={askingPrice}
            guess={estimated?.listPrice}
            min={least}
            optional
            autoFocus
            onChange={(cents) => {
              details.change({ askingPrice: cents });
              if (cents != null) onAsking(cents);
            }}
          />
          {!own && <Text style={styles.hint}>It is not for sale until you choose Sell it.</Text>}
          {done}
        </>
      )}
      {prices && open === 'lowest' && (
        <>
          <PriceField
            label="The least you would take"
            value={lowest}
            guess={lowestGuess}
            min={least}
            max={askingPrice ?? undefined}
            optional
            autoFocus
            onChange={(cents) => {
              details.change({ lowestPrice: cents });
              if (cents != null) onLowest(cents);
            }}
          />
          {done}
        </>
      )}
      {guessing && (
        <Text style={styles.hint}>Prices in grey are our guess. Tap one to type your own.</Text>
      )}
    </View>
  );
}

function SmallHeading({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <Text style={styles.small}>{children}</Text>;
}

const useStyles = themedStyles((colors) => ({
  small: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  hint: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  box: {
    flex: 1,
    minWidth: 0,
    minHeight: 68,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  boxOpen: { borderColor: colors.green, backgroundColor: colors.greenWash },
  boxLabel: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  price: { fontFamily: type.bold, fontSize: 18, lineHeight: 24, color: colors.ink },
  guess: { fontFamily: type.semibold, color: colors.muted },
  add: { color: colors.green },
}));
