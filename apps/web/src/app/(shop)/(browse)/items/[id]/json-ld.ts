import type { StorefrontItem } from '@storage/api';
import { conditionText } from '@storage/core';

const centimetres = (value: number | null) =>
  value == null ? undefined : { '@type': 'QuantitativeValue', value, unitCode: 'CMT' };

/** What search engines read about a thing (schema.org Product). */
export function productJsonLd(item: StorefrontItem, page: { url: string; photos: string[] }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.title,
    description: [
      item.description,
      `Condition: ${conditionText(item.condition, item.condition_note)}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    image: page.photos,
    sku: item.id,
    category: item.category_name,
    brand: item.brand ? { '@type': 'Brand', name: item.brand } : undefined,
    model: item.model ?? undefined,
    color: item.color ?? undefined,
    width: centimetres(item.width_cm),
    depth: centimetres(item.depth_cm),
    height: centimetres(item.height_cm),
    itemCondition: 'https://schema.org/UsedCondition',
    offers: {
      '@type': 'Offer',
      price: (item.price / 100).toFixed(2),
      priceCurrency: 'CAD',
      availability:
        item.shipping_cents == null
          ? 'https://schema.org/InStoreOnly'
          : 'https://schema.org/InStock',
      shippingDetails:
        item.shipping_cents == null
          ? undefined
          : {
              '@type': 'OfferShippingDetails',
              shippingRate: {
                '@type': 'MonetaryAmount',
                value: (item.shipping_cents / 100).toFixed(2),
                currency: 'CAD',
              },
              shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'CA' },
            },
      url: page.url,
    },
  };
}
