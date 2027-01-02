export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      access_log: {
        Row: {
          action: Database['public']['Enums']['access_action'];
          actor_id: string;
          created_at: string;
          id: number;
          note: string | null;
          subject_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: Database['public']['Enums']['access_action'];
          actor_id: string;
          created_at?: string;
          id?: never;
          note?: string | null;
          subject_id: string;
        };
        Update: {
          action?: Database['public']['Enums']['access_action'];
          actor_id?: string;
          created_at?: string;
          id?: never;
          note?: string | null;
          subject_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'access_log_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'access_log_subject_id_fkey';
            columns: ['subject_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      agreement_acceptances: {
        Row: {
          accepted_at: string;
          customer_id: string;
          kind: Database['public']['Enums']['legal_kind'];
          version: number;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string;
          customer_id: string;
          kind?: Database['public']['Enums']['legal_kind'];
          version: number;
        };
        Update: {
          accepted_at?: string;
          customer_id?: string;
          kind?: Database['public']['Enums']['legal_kind'];
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'agreement_acceptances_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'agreement_acceptances_kind_version_fkey';
            columns: ['kind', 'version'];
            isOneToOne: false;
            referencedRelation: 'legal_documents';
            referencedColumns: ['kind', 'version'];
          },
        ];
      };
      ai_uses: {
        Row: {
          asked_by: string | null;
          cost_usd_micros: number | null;
          created_at: string;
          id: number;
          input_tokens: number;
          kind: Database['public']['Enums']['ai_use_kind'];
          model: string;
          output_tokens: number;
          owner_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          asked_by?: string | null;
          cost_usd_micros?: number | null;
          created_at?: string;
          id?: never;
          input_tokens: number;
          kind: Database['public']['Enums']['ai_use_kind'];
          model: string;
          output_tokens: number;
          owner_id?: string | null;
        };
        Update: {
          asked_by?: string | null;
          cost_usd_micros?: number | null;
          created_at?: string;
          id?: never;
          input_tokens?: number;
          kind?: Database['public']['Enums']['ai_use_kind'];
          model?: string;
          output_tokens?: number;
          owner_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'ai_uses_asked_by_fkey';
            columns: ['asked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ai_uses_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      categories: {
        Row: {
          name: string;
          position: number;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          name: string;
          position: number;
          slug: string;
        };
        Update: {
          name?: string;
          position?: number;
          slug?: string;
        };
        Relationships: [];
      };
      category_kinds: {
        Row: {
          category: string;
          name: string;
          position: number;
          slug: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          name: string;
          position: number;
          slug: string;
        };
        Update: {
          category?: string;
          name?: string;
          position?: number;
          slug?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'category_kinds_category_fkey';
            columns: ['category'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['slug'];
          },
        ];
      };
      channel_cursors: {
        Row: {
          channel: Database['public']['Enums']['sales_channel'];
          polled_until: string;
        };
        ComputedFields: never;
        Insert: {
          channel: Database['public']['Enums']['sales_channel'];
          polled_until: string;
        };
        Update: {
          channel?: Database['public']['Enums']['sales_channel'];
          polled_until?: string;
        };
        Relationships: [];
      };
      channel_orders: {
        Row: {
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_order_id: string;
          item_id: string | null;
          order_id: string | null;
          outcome: string;
        };
        ComputedFields: never;
        Insert: {
          channel: Database['public']['Enums']['sales_channel'];
          created_at?: string;
          external_order_id: string;
          item_id?: string | null;
          order_id?: string | null;
          outcome: string;
        };
        Update: {
          channel?: Database['public']['Enums']['sales_channel'];
          created_at?: string;
          external_order_id?: string;
          item_id?: string | null;
          order_id?: string | null;
          outcome?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'channel_orders_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'channel_orders_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'channel_orders_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'channel_orders_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
        ];
      };
      collection_booking_items: {
        Row: {
          booking_id: string;
          item_id: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id: string;
          item_id: string;
        };
        Update: {
          booking_id?: string;
          item_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'collection_booking_items_booking_id_fkey';
            columns: ['booking_id'];
            isOneToOne: false;
            referencedRelation: 'collection_bookings';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_booking_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_booking_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_booking_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      collection_bookings: {
        Row: {
          created_at: string;
          customer_id: string | null;
          id: string;
          order_id: string | null;
          status: Database['public']['Enums']['booking_status'];
          updated_at: string;
          window_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          customer_id?: string | null;
          id?: string;
          order_id?: string | null;
          status?: Database['public']['Enums']['booking_status'];
          updated_at?: string;
          window_id: string;
        };
        Update: {
          created_at?: string;
          customer_id?: string | null;
          id?: string;
          order_id?: string | null;
          status?: Database['public']['Enums']['booking_status'];
          updated_at?: string;
          window_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'collection_bookings_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_bookings_order_fk';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_bookings_window_id_fkey';
            columns: ['window_id'];
            isOneToOne: false;
            referencedRelation: 'collection_windows';
            referencedColumns: ['id'];
          },
        ];
      };
      collection_windows: {
        Row: {
          capacity: number;
          created_at: string;
          ends_at: string;
          id: string;
          site_id: string;
          starts_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          capacity?: number;
          created_at?: string;
          ends_at: string;
          id?: string;
          site_id: string;
          starts_at: string;
          updated_at?: string;
        };
        Update: {
          capacity?: number;
          created_at?: string;
          ends_at?: string;
          id?: string;
          site_id?: string;
          starts_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'collection_windows_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'collection_windows_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      deliveries: {
        Row: {
          address: string;
          booked_by: string | null;
          created_at: string;
          customer_id: string;
          delivered_at: string | null;
          delivered_by: string | null;
          delivery_date: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          price_cents: number;
          received_by: string | null;
          site_id: string;
          status: Database['public']['Enums']['delivery_status'];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          booked_by?: string | null;
          created_at?: string;
          customer_id: string;
          delivered_at?: string | null;
          delivered_by?: string | null;
          delivery_date: string;
          driver_id?: string | null;
          id?: string;
          notes?: string | null;
          price_cents: number;
          received_by?: string | null;
          site_id: string;
          status?: Database['public']['Enums']['delivery_status'];
          updated_at?: string;
        };
        Update: {
          address?: string;
          booked_by?: string | null;
          created_at?: string;
          customer_id?: string;
          delivered_at?: string | null;
          delivered_by?: string | null;
          delivery_date?: string;
          driver_id?: string | null;
          id?: string;
          notes?: string | null;
          price_cents?: number;
          received_by?: string | null;
          site_id?: string;
          status?: Database['public']['Enums']['delivery_status'];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'deliveries_booked_by_fkey';
            columns: ['booked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deliveries_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deliveries_delivered_by_fkey';
            columns: ['delivered_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deliveries_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deliveries_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'deliveries_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      delivery_bins: {
        Row: {
          delivery_id: string;
          loaded_at: string | null;
          location_id: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          delivery_id: string;
          loaded_at?: string | null;
          location_id: string;
          name: string;
        };
        Update: {
          delivery_id?: string;
          loaded_at?: string | null;
          location_id?: string;
          name?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'delivery_bins_delivery_id_fkey';
            columns: ['delivery_id'];
            isOneToOne: false;
            referencedRelation: 'deliveries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_bins_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_bins_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      delivery_items: {
        Row: {
          delivery_id: string;
          item_id: string;
          location_id: string;
        };
        ComputedFields: never;
        Insert: {
          delivery_id: string;
          item_id: string;
          location_id: string;
        };
        Update: {
          delivery_id?: string;
          item_id?: string;
          location_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'delivery_items_delivery_id_fkey';
            columns: ['delivery_id'];
            isOneToOne: false;
            referencedRelation: 'deliveries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_items_delivery_id_location_id_fkey';
            columns: ['delivery_id', 'location_id'];
            isOneToOne: false;
            referencedRelation: 'delivery_bins';
            referencedColumns: ['delivery_id', 'location_id'];
          },
          {
            foreignKeyName: 'delivery_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'delivery_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      emails: {
        Row: {
          body: string;
          created_at: string;
          error: string | null;
          id: string;
          order_id: string | null;
          sent_at: string | null;
          subject: string;
          to_email: string;
          to_name: string | null;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          created_at?: string;
          error?: string | null;
          id?: string;
          order_id?: string | null;
          sent_at?: string | null;
          subject: string;
          to_email: string;
          to_name?: string | null;
        };
        Update: {
          body?: string;
          created_at?: string;
          error?: string | null;
          id?: string;
          order_id?: string | null;
          sent_at?: string | null;
          subject?: string;
          to_email?: string;
          to_name?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'emails_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
        ];
      };
      feedback: {
        Row: {
          app_version: string | null;
          created_at: string;
          customer_id: string;
          handled_at: string | null;
          handled_by: string | null;
          id: string;
          message: string;
          screen: string | null;
        };
        ComputedFields: never;
        Insert: {
          app_version?: string | null;
          created_at?: string;
          customer_id: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id: string;
          message: string;
          screen?: string | null;
        };
        Update: {
          app_version?: string | null;
          created_at?: string;
          customer_id?: string;
          handled_at?: string | null;
          handled_by?: string | null;
          id?: string;
          message?: string;
          screen?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'feedback_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'feedback_handled_by_fkey';
            columns: ['handled_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      home_listings: {
        Row: {
          blocked_at: string | null;
          blocked_reason: string | null;
          description: string | null;
          item_id: string;
          listed_at: string;
          listed_by: string | null;
          price_cents: number;
          shipping_cents: number;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          blocked_at?: string | null;
          blocked_reason?: string | null;
          description?: string | null;
          item_id: string;
          listed_at?: string;
          listed_by?: string | null;
          price_cents: number;
          shipping_cents: number;
          title: string;
          updated_at?: string;
        };
        Update: {
          blocked_at?: string | null;
          blocked_reason?: string | null;
          description?: string | null;
          item_id?: string;
          listed_at?: string;
          listed_by?: string | null;
          price_cents?: number;
          shipping_cents?: number;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'home_listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_listings_listed_by_fkey';
            columns: ['listed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      home_plan_payments: {
        Row: {
          amount_cents: number;
          created_at: string;
          currency: string;
          customer_id: string;
          dispute: string | null;
          external_id: string;
          id: string;
          paid_at: string;
          plan_id: string;
          refunded_cents: number;
          stripe_payment_intent_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          created_at?: string;
          currency?: string;
          customer_id: string;
          dispute?: string | null;
          external_id: string;
          id?: string;
          paid_at: string;
          plan_id: string;
          refunded_cents?: number;
          stripe_payment_intent_id?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          created_at?: string;
          currency?: string;
          customer_id?: string;
          dispute?: string | null;
          external_id?: string;
          id?: string;
          paid_at?: string;
          plan_id?: string;
          refunded_cents?: number;
          stripe_payment_intent_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'home_plan_payments_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_plan_payments_plan_id_fkey';
            columns: ['plan_id'];
            isOneToOne: false;
            referencedRelation: 'home_plans';
            referencedColumns: ['id'];
          },
        ];
      };
      home_plans: {
        Row: {
          cancels: boolean;
          created_at: string;
          currency: string;
          customer_id: string;
          ended_at: string | null;
          external_id: string;
          id: string;
          period_end: string;
          price_cents: number;
          sandbox: boolean;
          source: string;
          status: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          cancels?: boolean;
          created_at?: string;
          currency?: string;
          customer_id: string;
          ended_at?: string | null;
          external_id: string;
          id?: string;
          period_end: string;
          price_cents: number;
          sandbox?: boolean;
          source?: string;
          status: string;
          updated_at?: string;
        };
        Update: {
          cancels?: boolean;
          created_at?: string;
          currency?: string;
          customer_id?: string;
          ended_at?: string | null;
          external_id?: string;
          id?: string;
          period_end?: string;
          price_cents?: number;
          sandbox?: boolean;
          source?: string;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'home_plans_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      home_sales: {
        Row: {
          buyer_name: string | null;
          cancel_reason: string | null;
          cancelled_at: string | null;
          carrier: string | null;
          done_at: string | null;
          fee_cents: number;
          item_id: string;
          order_id: string;
          owner_id: string;
          price_cents: number;
          problem: string | null;
          problem_at: string | null;
          refund_error: string | null;
          refunded_at: string | null;
          reminded_at: string | null;
          settles_at: string | null;
          ship_by: string;
          ship_to: Json | null;
          shipped_at: string | null;
          shipping_cents: number;
          sold_at: string;
          title: string;
          tracking: string | null;
        };
        ComputedFields: never;
        Insert: {
          buyer_name?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          carrier?: string | null;
          done_at?: string | null;
          fee_cents: number;
          item_id: string;
          order_id: string;
          owner_id: string;
          price_cents: number;
          problem?: string | null;
          problem_at?: string | null;
          refund_error?: string | null;
          refunded_at?: string | null;
          reminded_at?: string | null;
          settles_at?: string | null;
          ship_by: string;
          ship_to?: Json | null;
          shipped_at?: string | null;
          shipping_cents: number;
          sold_at?: string;
          title: string;
          tracking?: string | null;
        };
        Update: {
          buyer_name?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          carrier?: string | null;
          done_at?: string | null;
          fee_cents?: number;
          item_id?: string;
          order_id?: string;
          owner_id?: string;
          price_cents?: number;
          problem?: string | null;
          problem_at?: string | null;
          refund_error?: string | null;
          refunded_at?: string | null;
          reminded_at?: string | null;
          settles_at?: string | null;
          ship_by?: string;
          ship_to?: Json | null;
          shipped_at?: string | null;
          shipping_cents?: number;
          sold_at?: string;
          title?: string;
          tracking?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'home_sales_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_sales_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_sales_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_sales_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: true;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'home_sales_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      host_applications: {
        Row: {
          about: string;
          address: string | null;
          area: string | null;
          bin_intake_cents: number;
          bin_price_cents: number;
          bins_max: number;
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          host_id: string;
          host_paused_at: string | null;
          id: string;
          intro: string | null;
          key_holders: string | null;
          keys_changed_at: string;
          large_max: number;
          large_price_cents: number;
          location_id: string;
          place_changed_at: string;
          place_kind: Database['public']['Enums']['location_kind'];
          place_name: string;
          reason: string | null;
          right_to_use: string;
          second_look_at: string | null;
          site_id: string | null;
          status: Database['public']['Enums']['host_status'];
          stop_asked_at: string | null;
          stop_words: string | null;
          team_pause_reason: string | null;
          team_paused_at: string | null;
          thing_intake_cents: number;
          times: string;
          timezone: string;
          trained_at: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          about: string;
          address?: string | null;
          area?: string | null;
          bin_intake_cents: number;
          bin_price_cents: number;
          bins_max: number;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          host_id: string;
          host_paused_at?: string | null;
          id?: string;
          intro?: string | null;
          key_holders?: string | null;
          keys_changed_at?: string;
          large_max: number;
          large_price_cents: number;
          location_id: string;
          place_changed_at?: string;
          place_kind: Database['public']['Enums']['location_kind'];
          place_name: string;
          reason?: string | null;
          right_to_use: string;
          second_look_at?: string | null;
          site_id?: string | null;
          status?: Database['public']['Enums']['host_status'];
          stop_asked_at?: string | null;
          stop_words?: string | null;
          team_pause_reason?: string | null;
          team_paused_at?: string | null;
          thing_intake_cents: number;
          times: string;
          timezone?: string;
          trained_at?: string | null;
          updated_at?: string;
        };
        Update: {
          about?: string;
          address?: string | null;
          area?: string | null;
          bin_intake_cents?: number;
          bin_price_cents?: number;
          bins_max?: number;
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          host_id?: string;
          host_paused_at?: string | null;
          id?: string;
          intro?: string | null;
          key_holders?: string | null;
          keys_changed_at?: string;
          large_max?: number;
          large_price_cents?: number;
          location_id?: string;
          place_changed_at?: string;
          place_kind?: Database['public']['Enums']['location_kind'];
          place_name?: string;
          reason?: string | null;
          right_to_use?: string;
          second_look_at?: string | null;
          site_id?: string | null;
          status?: Database['public']['Enums']['host_status'];
          stop_asked_at?: string | null;
          stop_words?: string | null;
          team_pause_reason?: string | null;
          team_paused_at?: string | null;
          thing_intake_cents?: number;
          times?: string;
          timezone?: string;
          trained_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_applications_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_applications_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_applications_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_applications_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_applications_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: true;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_applications_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: true;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      host_bins: {
        Row: {
          location_id: string;
          seal: string | null;
          stay_id: string;
          visit_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          location_id: string;
          seal?: string | null;
          stay_id: string;
          visit_id?: string | null;
        };
        Update: {
          location_id?: string;
          seal?: string | null;
          stay_id?: string;
          visit_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_bins_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: true;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_bins_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: true;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_bins_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_bins_visit_id_fkey';
            columns: ['visit_id'];
            isOneToOne: false;
            referencedRelation: 'host_visits';
            referencedColumns: ['id'];
          },
        ];
      };
      host_blocks: {
        Row: {
          at: string;
          blocked_id: string;
          blocker_id: string;
        };
        ComputedFields: never;
        Insert: {
          at?: string;
          blocked_id: string;
          blocker_id: string;
        };
        Update: {
          at?: string;
          blocked_id?: string;
          blocker_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_blocks_blocked_id_fkey';
            columns: ['blocked_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_blocks_blocker_id_fkey';
            columns: ['blocker_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      host_charges: {
        Row: {
          account_id: string | null;
          amount_cents: number;
          application_id: string | null;
          attempts: number;
          claimed_at: string | null;
          created_at: string;
          dispute: string | null;
          failures: number;
          host_back_cents: number;
          host_cents: number;
          host_id: string;
          id: string;
          intake_cents: number;
          kind: string;
          last_error: string | null;
          lines: NonNullable<Json>;
          next_attempt_at: string | null;
          paid_at: string | null;
          payment_intent_id: string | null;
          payment_method_id: string | null;
          period_from: string | null;
          period_to: string | null;
          refunded_cents: number;
          rent_cents: number;
          renter_id: string;
          share_cents: number;
          status: string;
          stay_id: string | null;
          visit_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          account_id?: string | null;
          amount_cents?: never;
          application_id?: string | null;
          attempts?: number;
          claimed_at?: string | null;
          created_at?: string;
          dispute?: string | null;
          failures?: number;
          host_back_cents?: number;
          host_cents?: never;
          host_id: string;
          id?: string;
          intake_cents: number;
          kind: string;
          last_error?: string | null;
          lines: NonNullable<Json>;
          next_attempt_at?: string | null;
          paid_at?: string | null;
          payment_intent_id?: string | null;
          payment_method_id?: string | null;
          period_from?: string | null;
          period_to?: string | null;
          refunded_cents?: number;
          rent_cents: number;
          renter_id: string;
          share_cents: number;
          status?: string;
          stay_id?: string | null;
          visit_id?: string | null;
        };
        Update: {
          account_id?: string | null;
          amount_cents?: never;
          application_id?: string | null;
          attempts?: number;
          claimed_at?: string | null;
          created_at?: string;
          dispute?: string | null;
          failures?: number;
          host_back_cents?: number;
          host_cents?: never;
          host_id?: string;
          id?: string;
          intake_cents?: number;
          kind?: string;
          last_error?: string | null;
          lines?: NonNullable<Json>;
          next_attempt_at?: string | null;
          paid_at?: string | null;
          payment_intent_id?: string | null;
          payment_method_id?: string | null;
          period_from?: string | null;
          period_to?: string | null;
          refunded_cents?: number;
          rent_cents?: number;
          renter_id?: string;
          share_cents?: number;
          status?: string;
          stay_id?: string | null;
          visit_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_charges_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_charges_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_charges_renter_id_fkey';
            columns: ['renter_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_charges_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_charges_visit_id_fkey';
            columns: ['visit_id'];
            isOneToOne: false;
            referencedRelation: 'host_visits';
            referencedColumns: ['id'];
          },
        ];
      };
      host_check_plans: {
        Row: {
          application_id: string;
          next_at: string;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          next_at: string;
        };
        Update: {
          application_id?: string;
          next_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_check_plans_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: true;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
        ];
      };
      host_checks: {
        Row: {
          application_id: string;
          checked_on: string;
          ended_told_at: string | null;
          expires_on: string | null;
          id: number;
          kind: Database['public']['Enums']['host_check_kind'];
          note: string | null;
          passed: boolean;
          recorded_at: string;
          recorded_by: string | null;
          reminded_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          checked_on: string;
          ended_told_at?: string | null;
          expires_on?: string | null;
          id?: never;
          kind: Database['public']['Enums']['host_check_kind'];
          note?: string | null;
          passed: boolean;
          recorded_at?: string;
          recorded_by?: string | null;
          reminded_at?: string | null;
        };
        Update: {
          application_id?: string;
          checked_on?: string;
          ended_told_at?: string | null;
          expires_on?: string | null;
          id?: never;
          kind?: Database['public']['Enums']['host_check_kind'];
          note?: string | null;
          passed?: boolean;
          recorded_at?: string;
          recorded_by?: string | null;
          reminded_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_checks_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_checks_recorded_by_fkey';
            columns: ['recorded_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      host_claim_items: {
        Row: {
          claim_id: string;
          item_id: string;
          title: string;
        };
        ComputedFields: never;
        Insert: {
          claim_id: string;
          item_id: string;
          title: string;
        };
        Update: {
          claim_id?: string;
          item_id?: string;
          title?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_claim_items_claim_id_fkey';
            columns: ['claim_id'];
            isOneToOne: false;
            referencedRelation: 'host_claims';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claim_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claim_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claim_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      host_claim_notes: {
        Row: {
          at: string;
          author_id: string | null;
          claim_id: string;
          id: string;
          photos: string[];
          side: string;
          words: string;
        };
        ComputedFields: never;
        Insert: {
          at?: string;
          author_id?: string | null;
          claim_id: string;
          id: string;
          photos?: string[];
          side: string;
          words: string;
        };
        Update: {
          at?: string;
          author_id?: string | null;
          claim_id?: string;
          id?: string;
          photos?: string[];
          side?: string;
          words?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_claim_notes_author_id_fkey';
            columns: ['author_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claim_notes_claim_id_fkey';
            columns: ['claim_id'];
            isOneToOne: false;
            referencedRelation: 'host_claims';
            referencedColumns: ['id'];
          },
        ];
      };
      host_claims: {
        Row: {
          application_id: string | null;
          asks_cents: number | null;
          closed_at: string | null;
          closed_by: string | null;
          closing_words: string | null;
          host_id: string;
          id: string;
          kind: string;
          opened_at: string;
          opened_by: string;
          outcome: string | null;
          practice: boolean;
          renter_id: string;
          status: string;
          stay_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id?: string | null;
          asks_cents?: number | null;
          closed_at?: string | null;
          closed_by?: string | null;
          closing_words?: string | null;
          host_id: string;
          id: string;
          kind: string;
          opened_at?: string;
          opened_by: string;
          outcome?: string | null;
          practice: boolean;
          renter_id: string;
          status?: string;
          stay_id?: string | null;
        };
        Update: {
          application_id?: string | null;
          asks_cents?: number | null;
          closed_at?: string | null;
          closed_by?: string | null;
          closing_words?: string | null;
          host_id?: string;
          id?: string;
          kind?: string;
          opened_at?: string;
          opened_by?: string;
          outcome?: string | null;
          practice?: boolean;
          renter_id?: string;
          status?: string;
          stay_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_claims_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claims_closed_by_fkey';
            columns: ['closed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claims_host_id_fkey';
            columns: ['host_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claims_renter_id_fkey';
            columns: ['renter_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_claims_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
        ];
      };
      host_events: {
        Row: {
          actor_id: string | null;
          application_id: string;
          created_at: string;
          id: number;
          note: string | null;
          what: string;
        };
        ComputedFields: never;
        Insert: {
          actor_id?: string | null;
          application_id: string;
          created_at?: string;
          id?: never;
          note?: string | null;
          what: string;
        };
        Update: {
          actor_id?: string | null;
          application_id?: string;
          created_at?: string;
          id?: never;
          note?: string | null;
          what?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_events_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
        ];
      };
      host_helpers: {
        Row: {
          application_id: string;
          checked_on: string | null;
          created_at: string;
          email: string;
          expires_on: string | null;
          id: string;
          name: string;
          profile_id: string | null;
          trained_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          checked_on?: string | null;
          created_at?: string;
          email: string;
          expires_on?: string | null;
          id?: string;
          name: string;
          profile_id?: string | null;
          trained_at?: string | null;
        };
        Update: {
          application_id?: string;
          checked_on?: string | null;
          created_at?: string;
          email?: string;
          expires_on?: string | null;
          id?: string;
          name?: string;
          profile_id?: string | null;
          trained_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_helpers_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_helpers_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      host_move_out_pieces: {
        Row: {
          at: string;
          bin_id: string | null;
          by: string | null;
          id: number;
          item_id: string | null;
          move_out_id: string;
          name: string;
          seal: string | null;
          seal_whole: boolean | null;
          stay_id: string;
          to_id: string | null;
          words: string | null;
        };
        ComputedFields: never;
        Insert: {
          at?: string;
          bin_id?: string | null;
          by?: string | null;
          id?: never;
          item_id?: string | null;
          move_out_id: string;
          name: string;
          seal?: string | null;
          seal_whole?: boolean | null;
          stay_id: string;
          to_id?: string | null;
          words?: string | null;
        };
        Update: {
          at?: string;
          bin_id?: string | null;
          by?: string | null;
          id?: never;
          item_id?: string | null;
          move_out_id?: string;
          name?: string;
          seal?: string | null;
          seal_whole?: boolean | null;
          stay_id?: string;
          to_id?: string | null;
          words?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_move_out_pieces_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_by_fkey';
            columns: ['by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_move_out_id_fkey';
            columns: ['move_out_id'];
            isOneToOne: false;
            referencedRelation: 'host_move_outs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_to_id_fkey';
            columns: ['to_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_pieces_to_id_fkey';
            columns: ['to_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      host_move_out_stays: {
        Row: {
          asked_us_at: string | null;
          move_out_id: string;
          stay_id: string;
          was_ends_on: string | null;
          was_notice_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          asked_us_at?: string | null;
          move_out_id: string;
          stay_id: string;
          was_ends_on?: string | null;
          was_notice_by?: string | null;
        };
        Update: {
          asked_us_at?: string | null;
          move_out_id?: string;
          stay_id?: string;
          was_ends_on?: string | null;
          was_notice_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_move_out_stays_move_out_id_fkey';
            columns: ['move_out_id'];
            isOneToOne: false;
            referencedRelation: 'host_move_outs';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_out_stays_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
        ];
      };
      host_move_outs: {
        Row: {
          application_id: string;
          called_off: boolean;
          collect_by: string;
          ended_at: string | null;
          id: string;
          practice: boolean;
          reason: string;
          started_at: string;
          started_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          called_off?: boolean;
          collect_by: string;
          ended_at?: string | null;
          id?: string;
          practice: boolean;
          reason: string;
          started_at?: string;
          started_by?: string | null;
        };
        Update: {
          application_id?: string;
          called_off?: boolean;
          collect_by?: string;
          ended_at?: string | null;
          id?: string;
          practice?: boolean;
          reason?: string;
          started_at?: string;
          started_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_move_outs_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_move_outs_started_by_fkey';
            columns: ['started_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      host_refunds: {
        Row: {
          amount_cents: number;
          asked_by: string | null;
          charge_id: string;
          created_at: string;
          id: string;
          reason: string | null;
          status: string;
          stripe_refund_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          asked_by?: string | null;
          charge_id: string;
          created_at?: string;
          id: string;
          reason?: string | null;
          status?: string;
          stripe_refund_id?: string | null;
        };
        Update: {
          amount_cents?: number;
          asked_by?: string | null;
          charge_id?: string;
          created_at?: string;
          id?: string;
          reason?: string | null;
          status?: string;
          stripe_refund_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_refunds_asked_by_fkey';
            columns: ['asked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_refunds_charge_id_fkey';
            columns: ['charge_id'];
            isOneToOne: false;
            referencedRelation: 'host_charges';
            referencedColumns: ['id'];
          },
        ];
      };
      host_reports: {
        Row: {
          about_id: string;
          application_id: string | null;
          at: string;
          closed_at: string | null;
          closed_by: string | null;
          closing_words: string | null;
          id: string;
          reporter_id: string;
          stay_id: string | null;
          words: string;
        };
        ComputedFields: never;
        Insert: {
          about_id: string;
          application_id?: string | null;
          at?: string;
          closed_at?: string | null;
          closed_by?: string | null;
          closing_words?: string | null;
          id: string;
          reporter_id: string;
          stay_id?: string | null;
          words: string;
        };
        Update: {
          about_id?: string;
          application_id?: string | null;
          at?: string;
          closed_at?: string | null;
          closed_by?: string | null;
          closing_words?: string | null;
          id?: string;
          reporter_id?: string;
          stay_id?: string | null;
          words?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_reports_about_id_fkey';
            columns: ['about_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_reports_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_reports_closed_by_fkey';
            columns: ['closed_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_reports_reporter_id_fkey';
            columns: ['reporter_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_reports_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
        ];
      };
      host_reviews: {
        Row: {
          at: string;
          hidden_at: string | null;
          hidden_why: string | null;
          side: string;
          stars: number;
          stay_id: string;
          words: string | null;
        };
        ComputedFields: never;
        Insert: {
          at?: string;
          hidden_at?: string | null;
          hidden_why?: string | null;
          side: string;
          stars: number;
          stay_id: string;
          words?: string | null;
        };
        Update: {
          at?: string;
          hidden_at?: string | null;
          hidden_why?: string | null;
          side?: string;
          stars?: number;
          stay_id?: string;
          words?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_reviews_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
        ];
      };
      host_spot_check_bins: {
        Row: {
          at: string | null;
          bin_id: string;
          check_id: string;
          photo: string | null;
          seal: string | null;
          seal_read: string | null;
        };
        ComputedFields: never;
        Insert: {
          at?: string | null;
          bin_id: string;
          check_id: string;
          photo?: string | null;
          seal?: string | null;
          seal_read?: string | null;
        };
        Update: {
          at?: string | null;
          bin_id?: string;
          check_id?: string;
          photo?: string | null;
          seal?: string | null;
          seal_read?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_spot_check_bins_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_spot_check_bins_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_spot_check_bins_check_id_fkey';
            columns: ['check_id'];
            isOneToOne: false;
            referencedRelation: 'host_spot_checks';
            referencedColumns: ['id'];
          },
        ];
      };
      host_spot_checks: {
        Row: {
          answered_at: string | null;
          application_id: string;
          asked_at: string;
          code: string;
          due_at: string;
          id: string;
          looked_at: string | null;
          looked_by: string | null;
          missed_at: string | null;
          practice: boolean;
          reminded_at: string | null;
          status: string;
          words: string | null;
        };
        ComputedFields: never;
        Insert: {
          answered_at?: string | null;
          application_id: string;
          asked_at?: string;
          code: string;
          due_at: string;
          id?: string;
          looked_at?: string | null;
          looked_by?: string | null;
          missed_at?: string | null;
          practice: boolean;
          reminded_at?: string | null;
          status?: string;
          words?: string | null;
        };
        Update: {
          answered_at?: string | null;
          application_id?: string;
          asked_at?: string;
          code?: string;
          due_at?: string;
          id?: string;
          looked_at?: string | null;
          looked_by?: string | null;
          missed_at?: string | null;
          practice?: boolean;
          reminded_at?: string | null;
          status?: string;
          words?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'host_spot_checks_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_spot_checks_looked_by_fkey';
            columns: ['looked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      host_stays: {
        Row: {
          accepted_at: string | null;
          application_id: string;
          created_at: string;
          created_by: string | null;
          ended_at: string | null;
          ends_on: string | null;
          id: string;
          notice_by: string | null;
          practice: boolean;
          rent_from: string | null;
          rent_to: string | null;
          renter_id: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          application_id: string;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          ends_on?: string | null;
          id?: string;
          notice_by?: string | null;
          practice?: boolean;
          rent_from?: string | null;
          rent_to?: string | null;
          renter_id: string;
        };
        Update: {
          accepted_at?: string | null;
          application_id?: string;
          created_at?: string;
          created_by?: string | null;
          ended_at?: string | null;
          ends_on?: string | null;
          id?: string;
          notice_by?: string | null;
          practice?: boolean;
          rent_from?: string | null;
          rent_to?: string | null;
          renter_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_stays_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_stays_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_stays_renter_id_fkey';
            columns: ['renter_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      host_times: {
        Row: {
          application_id: string;
          closes: string;
          opens: string;
          weekday: number;
        };
        ComputedFields: never;
        Insert: {
          application_id: string;
          closes: string;
          opens: string;
          weekday: number;
        };
        Update: {
          application_id?: string;
          closes?: string;
          opens?: string;
          weekday?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'host_times_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
        ];
      };
      host_visit_bins: {
        Row: {
          bin_id: string;
          seal_new: string | null;
          seal_was: string | null;
          seal_whole: boolean | null;
          visit_id: string;
        };
        ComputedFields: never;
        Insert: {
          bin_id: string;
          seal_new?: string | null;
          seal_was?: string | null;
          seal_whole?: boolean | null;
          visit_id: string;
        };
        Update: {
          bin_id?: string;
          seal_new?: string | null;
          seal_was?: string | null;
          seal_whole?: boolean | null;
          visit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_visit_bins_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_visit_bins_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_visit_bins_visit_id_fkey';
            columns: ['visit_id'];
            isOneToOne: false;
            referencedRelation: 'host_visits';
            referencedColumns: ['id'];
          },
        ];
      };
      host_visit_items: {
        Row: {
          item_id: string;
          visit_id: string;
        };
        ComputedFields: never;
        Insert: {
          item_id: string;
          visit_id: string;
        };
        Update: {
          item_id?: string;
          visit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'host_visit_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_visit_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_visit_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_visit_items_visit_id_fkey';
            columns: ['visit_id'];
            isOneToOne: false;
            referencedRelation: 'host_visits';
            referencedColumns: ['id'];
          },
        ];
      };
      host_visits: {
        Row: {
          answered_at: string | null;
          application_id: string;
          asked_at: string;
          bin_intake_cents: number | null;
          bin_price_cents: number | null;
          bins: number;
          checked_at: string | null;
          code: string;
          ended_at: string | null;
          ended_by: string | null;
          id: string;
          kind: string;
          large: number;
          large_price_cents: number | null;
          opened_at: string | null;
          opened_by: string | null;
          photos: string[];
          problem: string | null;
          rules_version: number | null;
          starts_at: string;
          status: string;
          stay_id: string;
          thing_intake_cents: number | null;
          what: string | null;
          words: string | null;
          wrong_codes: number;
        };
        ComputedFields: never;
        Insert: {
          answered_at?: string | null;
          application_id: string;
          asked_at?: string;
          bin_intake_cents?: number | null;
          bin_price_cents?: number | null;
          bins?: number;
          checked_at?: string | null;
          code: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id: string;
          kind: string;
          large?: number;
          large_price_cents?: number | null;
          opened_at?: string | null;
          opened_by?: string | null;
          photos?: string[];
          problem?: string | null;
          rules_version?: number | null;
          starts_at: string;
          status: string;
          stay_id: string;
          thing_intake_cents?: number | null;
          what?: string | null;
          words?: string | null;
          wrong_codes?: number;
        };
        Update: {
          answered_at?: string | null;
          application_id?: string;
          asked_at?: string;
          bin_intake_cents?: number | null;
          bin_price_cents?: number | null;
          bins?: number;
          checked_at?: string | null;
          code?: string;
          ended_at?: string | null;
          ended_by?: string | null;
          id?: string;
          kind?: string;
          large?: number;
          large_price_cents?: number | null;
          opened_at?: string | null;
          opened_by?: string | null;
          photos?: string[];
          problem?: string | null;
          rules_version?: number | null;
          starts_at?: string;
          status?: string;
          stay_id?: string;
          thing_intake_cents?: number | null;
          what?: string | null;
          words?: string | null;
          wrong_codes?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'host_visits_application_id_fkey';
            columns: ['application_id'];
            isOneToOne: false;
            referencedRelation: 'host_applications';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_visits_opened_by_fkey';
            columns: ['opened_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'host_visits_stay_id_fkey';
            columns: ['stay_id'];
            isOneToOne: false;
            referencedRelation: 'host_stays';
            referencedColumns: ['id'];
          },
        ];
      };
      item_insurance: {
        Row: {
          bought_on: string | null;
          created_at: string;
          item_id: string;
          serial_number: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bought_on?: string | null;
          created_at?: string;
          item_id: string;
          serial_number?: string | null;
          updated_at?: string;
        };
        Update: {
          bought_on?: string | null;
          created_at?: string;
          item_id?: string;
          serial_number?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'item_insurance_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_insurance_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_insurance_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      item_photos: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          is_main: boolean;
          item_id: string;
          kind: Database['public']['Enums']['photo_kind'];
          published_at: string | null;
          small_path: string | null;
          storage_path: string;
          thumb_path: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_main?: boolean;
          item_id: string;
          kind: Database['public']['Enums']['photo_kind'];
          published_at?: string | null;
          small_path?: string | null;
          storage_path: string;
          thumb_path?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          is_main?: boolean;
          item_id?: string;
          kind?: Database['public']['Enums']['photo_kind'];
          published_at?: string | null;
          small_path?: string | null;
          storage_path?: string;
          thumb_path?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'item_photos_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_photos_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_photos_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_photos_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      item_questions: {
        Row: {
          answer: string | null;
          answered_at: string | null;
          answered_by: string | null;
          asker_email: string | null;
          created_at: string;
          hidden_at: string | null;
          id: string;
          item_id: string;
          question: string;
        };
        ComputedFields: never;
        Insert: {
          answer?: string | null;
          answered_at?: string | null;
          answered_by?: string | null;
          asker_email?: string | null;
          created_at?: string;
          hidden_at?: string | null;
          id: string;
          item_id: string;
          question: string;
        };
        Update: {
          answer?: string | null;
          answered_at?: string | null;
          answered_by?: string | null;
          asker_email?: string | null;
          created_at?: string;
          hidden_at?: string | null;
          id?: string;
          item_id?: string;
          question?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'item_questions_answered_by_fkey';
            columns: ['answered_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_questions_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_questions_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_questions_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      item_receipts: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          item_id: string;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id: string;
          item_id: string;
          storage_path: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          item_id?: string;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'item_receipts_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_receipts_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_receipts_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_receipts_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      items: {
        Row: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        ComputedFields: never;
        Insert: {
          brand?: string | null;
          category?: string | null;
          category_at?: string | null;
          category_by?: string | null;
          color?: string | null;
          condition?: Database['public']['Enums']['item_condition'] | null;
          condition_note?: string | null;
          created_at?: string;
          depth_cm?: number | null;
          description?: string | null;
          estimated_value?: number | null;
          floor_price?: number | null;
          height_cm?: number | null;
          home_location_id?: string | null;
          id?: string;
          in_own_place?: boolean;
          kind?: string | null;
          label_id?: string | null;
          list_price?: number | null;
          listed_at?: string | null;
          location_id?: string | null;
          model?: string | null;
          owner_id: string;
          removed_at?: string | null;
          replacement_cost?: number | null;
          shared?: boolean;
          size_category?: Database['public']['Enums']['size_category'] | null;
          sort_guesses?: Json | null;
          sorted_in?: string | null;
          status: Database['public']['Enums']['item_status'];
          tags?: Database['public']['Enums']['thing_tag'][];
          title?: string | null;
          to_storage_at?: string | null;
          updated_at?: string;
          width_cm?: number | null;
        };
        Update: {
          brand?: string | null;
          category?: string | null;
          category_at?: string | null;
          category_by?: string | null;
          color?: string | null;
          condition?: Database['public']['Enums']['item_condition'] | null;
          condition_note?: string | null;
          created_at?: string;
          depth_cm?: number | null;
          description?: string | null;
          estimated_value?: number | null;
          floor_price?: number | null;
          height_cm?: number | null;
          home_location_id?: string | null;
          id?: string;
          in_own_place?: boolean;
          kind?: string | null;
          label_id?: string | null;
          list_price?: number | null;
          listed_at?: string | null;
          location_id?: string | null;
          model?: string | null;
          owner_id?: string;
          removed_at?: string | null;
          replacement_cost?: number | null;
          shared?: boolean;
          size_category?: Database['public']['Enums']['size_category'] | null;
          sort_guesses?: Json | null;
          sorted_in?: string | null;
          status?: Database['public']['Enums']['item_status'];
          tags?: Database['public']['Enums']['thing_tag'][];
          title?: string | null;
          to_storage_at?: string | null;
          updated_at?: string;
          width_cm?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: 'items_category_fkey';
            columns: ['category'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['slug'];
          },
          {
            foreignKeyName: 'items_kind_fkey';
            columns: ['kind'];
            isOneToOne: false;
            referencedRelation: 'category_kinds';
            referencedColumns: ['slug'];
          },
          {
            foreignKeyName: 'items_label_id_fkey';
            columns: ['label_id'];
            isOneToOne: true;
            referencedRelation: 'labels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'items_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'items_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'items_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      label_batches: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          label_count: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          label_count: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          label_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'label_batches_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      labels: {
        Row: {
          assigned_at: string | null;
          batch_id: string | null;
          code: string;
          created_at: string;
          id: string;
          retired_at: string | null;
          target_id: string | null;
          target_type: Database['public']['Enums']['label_target'] | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          assigned_at?: string | null;
          batch_id?: string | null;
          code: string;
          created_at?: string;
          id?: string;
          retired_at?: string | null;
          target_id?: string | null;
          target_type?: Database['public']['Enums']['label_target'] | null;
          updated_at?: string;
        };
        Update: {
          assigned_at?: string | null;
          batch_id?: string | null;
          code?: string;
          created_at?: string;
          id?: string;
          retired_at?: string | null;
          target_id?: string | null;
          target_type?: Database['public']['Enums']['label_target'] | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'labels_batch_id_fkey';
            columns: ['batch_id'];
            isOneToOne: false;
            referencedRelation: 'label_batches';
            referencedColumns: ['id'];
          },
        ];
      };
      ledger_entries: {
        Row: {
          amount: number;
          available_at: string;
          created_at: string;
          created_by: string | null;
          customer_id: string;
          description: string;
          id: string;
          idempotency_key: string | null;
          ref_id: string | null;
          ref_table: string | null;
          type: Database['public']['Enums']['ledger_type'];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          available_at?: string;
          created_at?: string;
          created_by?: string | null;
          customer_id: string;
          description: string;
          id?: string;
          idempotency_key?: string | null;
          ref_id?: string | null;
          ref_table?: string | null;
          type: Database['public']['Enums']['ledger_type'];
          updated_at?: string;
        };
        Update: {
          amount?: number;
          available_at?: string;
          created_at?: string;
          created_by?: string | null;
          customer_id?: string;
          description?: string;
          id?: string;
          idempotency_key?: string | null;
          ref_id?: string | null;
          ref_table?: string | null;
          type?: Database['public']['Enums']['ledger_type'];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'ledger_entries_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'ledger_entries_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      legal_documents: {
        Row: {
          body: string;
          draft: boolean;
          kind: Database['public']['Enums']['legal_kind'];
          published_at: string;
          published_by: string | null;
          title: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          draft?: boolean;
          kind: Database['public']['Enums']['legal_kind'];
          published_at?: string;
          published_by?: string | null;
          title: string;
          version: number;
        };
        Update: {
          body?: string;
          draft?: boolean;
          kind?: Database['public']['Enums']['legal_kind'];
          published_at?: string;
          published_by?: string | null;
          title?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'legal_documents_published_by_fkey';
            columns: ['published_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      listings: {
        Row: {
          attempts: number;
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_id: string | null;
          goal: Database['public']['Enums']['listing_goal'];
          id: string;
          item_id: string;
          last_error: string | null;
          last_synced_at: string | null;
          next_attempt_at: string | null;
          offer_id: string | null;
          status: Database['public']['Enums']['listing_status'];
          synced_version: number | null;
          updated_at: string;
          url: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          attempts?: number;
          channel: Database['public']['Enums']['sales_channel'];
          created_at?: string;
          external_id?: string | null;
          goal?: Database['public']['Enums']['listing_goal'];
          id?: string;
          item_id: string;
          last_error?: string | null;
          last_synced_at?: string | null;
          next_attempt_at?: string | null;
          offer_id?: string | null;
          status?: Database['public']['Enums']['listing_status'];
          synced_version?: number | null;
          updated_at?: string;
          url?: string | null;
          version?: number;
        };
        Update: {
          attempts?: number;
          channel?: Database['public']['Enums']['sales_channel'];
          created_at?: string;
          external_id?: string | null;
          goal?: Database['public']['Enums']['listing_goal'];
          id?: string;
          item_id?: string;
          last_error?: string | null;
          last_synced_at?: string | null;
          next_attempt_at?: string | null;
          offer_id?: string | null;
          status?: Database['public']['Enums']['listing_status'];
          synced_version?: number | null;
          updated_at?: string;
          url?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: 'listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      locations: {
        Row: {
          address: string | null;
          belongs_to: string | null;
          bin_level: number | null;
          bin_slot: number | null;
          city: string | null;
          created_at: string;
          delivery_price_cents: number | null;
          ebay_location_key: string | null;
          email: string | null;
          floor_number: number | null;
          hosted: boolean;
          id: string;
          kind: Database['public']['Enums']['location_kind'];
          map_cutouts: Json | null;
          map_depth: number | null;
          map_door: string | null;
          map_width: number | null;
          map_x: number | null;
          map_y: number | null;
          name: string;
          owner_id: string | null;
          parent_id: string | null;
          phone: string | null;
          photo_path: string | null;
          pickup_notice_days: number | null;
          pickup_price_cents: number | null;
          pickup_weekdays: number[];
          removed_at: string | null;
          shared: boolean;
          shelf_levels: number | null;
          shelf_slots: number | null;
          size_depth: number | null;
          size_height: number | null;
          size_width: number | null;
          timezone: string | null;
          updated_at: string;
          zone: Database['public']['Enums']['location_zone'] | null;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          belongs_to?: string | null;
          bin_level?: number | null;
          bin_slot?: number | null;
          city?: string | null;
          created_at?: string;
          delivery_price_cents?: number | null;
          ebay_location_key?: string | null;
          email?: string | null;
          floor_number?: number | null;
          hosted?: boolean;
          id?: string;
          kind: Database['public']['Enums']['location_kind'];
          map_cutouts?: Json | null;
          map_depth?: number | null;
          map_door?: string | null;
          map_width?: number | null;
          map_x?: number | null;
          map_y?: number | null;
          name: string;
          owner_id?: string | null;
          parent_id?: string | null;
          phone?: string | null;
          photo_path?: string | null;
          pickup_notice_days?: number | null;
          pickup_price_cents?: number | null;
          pickup_weekdays?: number[];
          removed_at?: string | null;
          shared?: boolean;
          shelf_levels?: number | null;
          shelf_slots?: number | null;
          size_depth?: number | null;
          size_height?: number | null;
          size_width?: number | null;
          timezone?: string | null;
          updated_at?: string;
          zone?: Database['public']['Enums']['location_zone'] | null;
        };
        Update: {
          address?: string | null;
          belongs_to?: string | null;
          bin_level?: number | null;
          bin_slot?: number | null;
          city?: string | null;
          created_at?: string;
          delivery_price_cents?: number | null;
          ebay_location_key?: string | null;
          email?: string | null;
          floor_number?: number | null;
          hosted?: boolean;
          id?: string;
          kind?: Database['public']['Enums']['location_kind'];
          map_cutouts?: Json | null;
          map_depth?: number | null;
          map_door?: string | null;
          map_width?: number | null;
          map_x?: number | null;
          map_y?: number | null;
          name?: string;
          owner_id?: string | null;
          parent_id?: string | null;
          phone?: string | null;
          photo_path?: string | null;
          pickup_notice_days?: number | null;
          pickup_price_cents?: number | null;
          pickup_weekdays?: number[];
          removed_at?: string | null;
          shared?: boolean;
          shelf_levels?: number | null;
          shelf_slots?: number | null;
          size_depth?: number | null;
          size_height?: number | null;
          size_width?: number | null;
          timezone?: string | null;
          updated_at?: string;
          zone?: Database['public']['Enums']['location_zone'] | null;
        };
        Relationships: [
          {
            foreignKeyName: 'locations_belongs_to_fkey';
            columns: ['belongs_to'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'locations_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'locations_parent_id_fkey';
            columns: ['parent_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'locations_parent_id_fkey';
            columns: ['parent_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      marketplaces: {
        Row: {
          can_connect: boolean;
          description_max: number | null;
          has_title: boolean;
          is_active: boolean;
          name: string;
          photos_max: number | null;
          post_url: string | null;
          slug: string;
          sort_order: number;
          tip: string | null;
          title_max: number | null;
        };
        ComputedFields: never;
        Insert: {
          can_connect?: boolean;
          description_max?: number | null;
          has_title?: boolean;
          is_active?: boolean;
          name: string;
          photos_max?: number | null;
          post_url?: string | null;
          slug: string;
          sort_order?: number;
          tip?: string | null;
          title_max?: number | null;
        };
        Update: {
          can_connect?: boolean;
          description_max?: number | null;
          has_title?: boolean;
          is_active?: boolean;
          name?: string;
          photos_max?: number | null;
          post_url?: string | null;
          slug?: string;
          sort_order?: number;
          tip?: string | null;
          title_max?: number | null;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          body: string;
          created_at: string;
          devices: number | null;
          error: string | null;
          id: string;
          item_id: string | null;
          kind: Database['public']['Enums']['notification_kind'];
          sent_at: string | null;
          title: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body: string;
          created_at?: string;
          devices?: number | null;
          error?: string | null;
          id?: string;
          item_id?: string | null;
          kind: Database['public']['Enums']['notification_kind'];
          sent_at?: string | null;
          title: string;
          user_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          devices?: number | null;
          error?: string | null;
          id?: string;
          item_id?: string | null;
          kind?: Database['public']['Enums']['notification_kind'];
          sent_at?: string | null;
          title?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'notifications_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'notifications_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      orders: {
        Row: {
          buyer_email: string | null;
          buyer_name: string | null;
          buyer_phone: string | null;
          buyer_token: string;
          channel: Database['public']['Enums']['sales_channel'];
          channel_fees: number;
          created_at: string;
          dispute_amount: number | null;
          dispute_due_at: string | null;
          dispute_id: string | null;
          dispute_status: string | null;
          external_order_id: string | null;
          id: string;
          item_id: string;
          refund_reason: string | null;
          refunded_at: string | null;
          return_window_days: number;
          return_window_ends_at: string | null;
          returned_at: string | null;
          sale_price: number;
          status: Database['public']['Enums']['order_status'];
          stripe_checkout_session_id: string | null;
          stripe_payment_intent_id: string | null;
          stripe_refund_id: string | null;
          stripe_refunds: NonNullable<Json>;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          buyer_email?: string | null;
          buyer_name?: string | null;
          buyer_phone?: string | null;
          buyer_token?: string;
          channel: Database['public']['Enums']['sales_channel'];
          channel_fees?: number;
          created_at?: string;
          dispute_amount?: number | null;
          dispute_due_at?: string | null;
          dispute_id?: string | null;
          dispute_status?: string | null;
          external_order_id?: string | null;
          id?: string;
          item_id: string;
          refund_reason?: string | null;
          refunded_at?: string | null;
          return_window_days: number;
          return_window_ends_at?: string | null;
          returned_at?: string | null;
          sale_price: number;
          status?: Database['public']['Enums']['order_status'];
          stripe_checkout_session_id?: string | null;
          stripe_payment_intent_id?: string | null;
          stripe_refund_id?: string | null;
          stripe_refunds?: NonNullable<Json>;
          updated_at?: string;
        };
        Update: {
          buyer_email?: string | null;
          buyer_name?: string | null;
          buyer_phone?: string | null;
          buyer_token?: string;
          channel?: Database['public']['Enums']['sales_channel'];
          channel_fees?: number;
          created_at?: string;
          dispute_amount?: number | null;
          dispute_due_at?: string | null;
          dispute_id?: string | null;
          dispute_status?: string | null;
          external_order_id?: string | null;
          id?: string;
          item_id?: string;
          refund_reason?: string | null;
          refunded_at?: string | null;
          return_window_days?: number;
          return_window_ends_at?: string | null;
          returned_at?: string | null;
          sale_price?: number;
          status?: Database['public']['Enums']['order_status'];
          stripe_checkout_session_id?: string | null;
          stripe_payment_intent_id?: string | null;
          stripe_refund_id?: string | null;
          stripe_refunds?: NonNullable<Json>;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'orders_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'orders_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'orders_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      own_ebay_accounts: {
        Row: {
          checked_at: string | null;
          connected_at: string;
          ebay_user_id: string;
          must_reconnect: boolean;
          orders_until: string;
          postal_code: string | null;
          profile_id: string;
          username: string;
        };
        ComputedFields: never;
        Insert: {
          checked_at?: string | null;
          connected_at?: string;
          ebay_user_id: string;
          must_reconnect?: boolean;
          orders_until?: string;
          postal_code?: string | null;
          profile_id: string;
          username: string;
        };
        Update: {
          checked_at?: string | null;
          connected_at?: string;
          ebay_user_id?: string;
          must_reconnect?: boolean;
          orders_until?: string;
          postal_code?: string | null;
          profile_id?: string;
          username?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'own_ebay_accounts_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      own_ebay_listings: {
        Row: {
          changed_at: string;
          error: string | null;
          id: string;
          item_id: string | null;
          listed_at: string;
          listing_id: string;
          mail_cents: number | null;
          offer_id: string;
          order_ids: string[];
          pickup: boolean;
          price_cents: number;
          profile_id: string;
          sku: string;
          state: string;
        };
        ComputedFields: never;
        Insert: {
          changed_at?: string;
          error?: string | null;
          id?: string;
          item_id?: string | null;
          listed_at?: string;
          listing_id: string;
          mail_cents?: number | null;
          offer_id: string;
          order_ids?: string[];
          pickup: boolean;
          price_cents: number;
          profile_id: string;
          sku: string;
          state?: string;
        };
        Update: {
          changed_at?: string;
          error?: string | null;
          id?: string;
          item_id?: string | null;
          listed_at?: string;
          listing_id?: string;
          mail_cents?: number | null;
          offer_id?: string;
          order_ids?: string[];
          pickup?: boolean;
          price_cents?: number;
          profile_id?: string;
          sku?: string;
          state?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'own_ebay_listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_ebay_listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_ebay_listings_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_ebay_listings_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'own_ebay_accounts';
            referencedColumns: ['profile_id'];
          },
        ];
      };
      own_posts: {
        Row: {
          id: string;
          item_id: string;
          marketplace: string;
          posted_at: string;
          posted_by: string | null;
          site_name: string | null;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          item_id: string;
          marketplace: string;
          posted_at?: string;
          posted_by?: string | null;
          site_name?: string | null;
        };
        Update: {
          id?: string;
          item_id?: string;
          marketplace?: string;
          posted_at?: string;
          posted_by?: string | null;
          site_name?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'own_posts_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_posts_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_posts_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_posts_marketplace_fkey';
            columns: ['marketplace'];
            isOneToOne: false;
            referencedRelation: 'marketplaces';
            referencedColumns: ['slug'];
          },
          {
            foreignKeyName: 'own_posts_posted_by_fkey';
            columns: ['posted_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      own_sales: {
        Row: {
          from_location_id: string | null;
          item_id: string;
          marketplace: string | null;
          price_cents: number | null;
          site_name: string | null;
          sold_at: string;
          sold_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          from_location_id?: string | null;
          item_id: string;
          marketplace?: string | null;
          price_cents?: number | null;
          site_name?: string | null;
          sold_at?: string;
          sold_by?: string | null;
        };
        Update: {
          from_location_id?: string | null;
          item_id?: string;
          marketplace?: string | null;
          price_cents?: number | null;
          site_name?: string | null;
          sold_at?: string;
          sold_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'own_sales_from_location_id_fkey';
            columns: ['from_location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_sales_from_location_id_fkey';
            columns: ['from_location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_sales_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_sales_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_sales_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: true;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'own_sales_marketplace_fkey';
            columns: ['marketplace'];
            isOneToOne: false;
            referencedRelation: 'marketplaces';
            referencedColumns: ['slug'];
          },
          {
            foreignKeyName: 'own_sales_sold_by_fkey';
            columns: ['sold_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      payouts: {
        Row: {
          amount: number;
          created_at: string;
          customer_id: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          note: string | null;
          status: Database['public']['Enums']['payout_status'];
          stripe_transfer_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          created_at?: string;
          customer_id: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          note?: string | null;
          status?: Database['public']['Enums']['payout_status'];
          stripe_transfer_id?: string | null;
          updated_at?: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          customer_id?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          id?: string;
          note?: string | null;
          status?: Database['public']['Enums']['payout_status'];
          stripe_transfer_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'payouts_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payouts_decided_by_fkey';
            columns: ['decided_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      pickup_items: {
        Row: {
          item_id: string;
          load_id: string | null;
          pickup_id: string;
        };
        ComputedFields: never;
        Insert: {
          item_id: string;
          load_id?: string | null;
          pickup_id: string;
        };
        Update: {
          item_id?: string;
          load_id?: string | null;
          pickup_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'pickup_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_items_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_items_load_id_fkey';
            columns: ['load_id'];
            isOneToOne: false;
            referencedRelation: 'pickup_loads';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_items_pickup_id_fkey';
            columns: ['pickup_id'];
            isOneToOne: false;
            referencedRelation: 'pickups';
            referencedColumns: ['id'];
          },
        ];
      };
      pickup_loads: {
        Row: {
          bin_id: string;
          bin_name: string;
          created_at: string;
          created_by: string | null;
          id: string;
          pickup_id: string;
        };
        ComputedFields: never;
        Insert: {
          bin_id: string;
          bin_name: string;
          created_at?: string;
          created_by?: string | null;
          id: string;
          pickup_id: string;
        };
        Update: {
          bin_id?: string;
          bin_name?: string;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          pickup_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'pickup_loads_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_loads_bin_id_fkey';
            columns: ['bin_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_loads_created_by_fkey';
            columns: ['created_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_loads_pickup_id_fkey';
            columns: ['pickup_id'];
            isOneToOne: false;
            referencedRelation: 'pickups';
            referencedColumns: ['id'];
          },
        ];
      };
      pickup_past_sign_offs: {
        Row: {
          collected_count: number;
          created_at: string;
          id: string;
          pickup_id: string;
          reopened_by: string | null;
          signed_off_at: string;
          signed_off_name: string;
          things: string[];
        };
        ComputedFields: never;
        Insert: {
          collected_count: number;
          created_at?: string;
          id?: string;
          pickup_id: string;
          reopened_by?: string | null;
          signed_off_at: string;
          signed_off_name: string;
          things: string[];
        };
        Update: {
          collected_count?: number;
          created_at?: string;
          id?: string;
          pickup_id?: string;
          reopened_by?: string | null;
          signed_off_at?: string;
          signed_off_name?: string;
          things?: string[];
        };
        Relationships: [
          {
            foreignKeyName: 'pickup_past_sign_offs_pickup_id_fkey';
            columns: ['pickup_id'];
            isOneToOne: false;
            referencedRelation: 'pickups';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickup_past_sign_offs_reopened_by_fkey';
            columns: ['reopened_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      pickups: {
        Row: {
          address: string;
          booked_by: string | null;
          collected_by: string | null;
          collected_count: number | null;
          created_at: string;
          customer_id: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          pickup_date: string;
          price_cents: number;
          signed_off_at: string | null;
          signed_off_name: string | null;
          site_id: string;
          status: Database['public']['Enums']['pickup_status'];
          updated_at: string;
          window_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          address: string;
          booked_by?: string | null;
          collected_by?: string | null;
          collected_count?: number | null;
          created_at?: string;
          customer_id: string;
          driver_id?: string | null;
          id?: string;
          notes?: string | null;
          pickup_date: string;
          price_cents?: number;
          signed_off_at?: string | null;
          signed_off_name?: string | null;
          site_id: string;
          status?: Database['public']['Enums']['pickup_status'];
          updated_at?: string;
          window_id?: string | null;
        };
        Update: {
          address?: string;
          booked_by?: string | null;
          collected_by?: string | null;
          collected_count?: number | null;
          created_at?: string;
          customer_id?: string;
          driver_id?: string | null;
          id?: string;
          notes?: string | null;
          pickup_date?: string;
          price_cents?: number;
          signed_off_at?: string | null;
          signed_off_name?: string | null;
          site_id?: string;
          status?: Database['public']['Enums']['pickup_status'];
          updated_at?: string;
          window_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'pickups_booked_by_fkey';
            columns: ['booked_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickups_collected_by_fkey';
            columns: ['collected_by'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickups_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickups_driver_id_fkey';
            columns: ['driver_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickups_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickups_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'pickups_window_id_fkey';
            columns: ['window_id'];
            isOneToOne: false;
            referencedRelation: 'collection_windows';
            referencedColumns: ['id'];
          },
        ];
      };
      profile_emails: {
        Row: {
          created_at: string;
          email: string;
          profile_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          profile_id: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          profile_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'profile_emails_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      profiles: {
        Row: {
          ai_allowed: boolean | null;
          ai_answered_at: string | null;
          ai_unlimited: boolean;
          card_brand: string | null;
          card_last4: string | null;
          created_at: string;
          deleted_at: string | null;
          early_access: boolean;
          email: string | null;
          full_name: string | null;
          home_unlimited: boolean;
          host_invited: boolean;
          host_renter_invited: boolean;
          id: string;
          intake_fee_waived: boolean;
          onboarded_at: string | null;
          own_places: boolean;
          payouts_ready: boolean;
          phone: string | null;
          role: Database['public']['Enums']['user_role'];
          stripe_connect_account_id: string | null;
          stripe_customer_id: string | null;
          stripe_payment_method_id: string | null;
          team_name: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          ai_allowed?: boolean | null;
          ai_answered_at?: string | null;
          ai_unlimited?: boolean;
          card_brand?: string | null;
          card_last4?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          early_access?: boolean;
          email?: string | null;
          full_name?: string | null;
          home_unlimited?: boolean;
          host_invited?: boolean;
          host_renter_invited?: boolean;
          id: string;
          intake_fee_waived?: boolean;
          onboarded_at?: string | null;
          own_places?: boolean;
          payouts_ready?: boolean;
          phone?: string | null;
          role?: Database['public']['Enums']['user_role'];
          stripe_connect_account_id?: string | null;
          stripe_customer_id?: string | null;
          stripe_payment_method_id?: string | null;
          team_name?: string | null;
          updated_at?: string;
        };
        Update: {
          ai_allowed?: boolean | null;
          ai_answered_at?: string | null;
          ai_unlimited?: boolean;
          card_brand?: string | null;
          card_last4?: string | null;
          created_at?: string;
          deleted_at?: string | null;
          early_access?: boolean;
          email?: string | null;
          full_name?: string | null;
          home_unlimited?: boolean;
          host_invited?: boolean;
          host_renter_invited?: boolean;
          id?: string;
          intake_fee_waived?: boolean;
          onboarded_at?: string | null;
          own_places?: boolean;
          payouts_ready?: boolean;
          phone?: string | null;
          role?: Database['public']['Enums']['user_role'];
          stripe_connect_account_id?: string | null;
          stripe_customer_id?: string | null;
          stripe_payment_method_id?: string | null;
          team_name?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      push_tokens: {
        Row: {
          created_at: string;
          platform: string;
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          platform: string;
          token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          platform?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'push_tokens_user_id_fkey';
            columns: ['user_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      rentals: {
        Row: {
          created_at: string;
          customer_id: string;
          ended_at: string | null;
          id: string;
          item_id: string | null;
          kind: Database['public']['Enums']['rental_kind'];
          location_id: string;
          started_at: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          customer_id: string;
          ended_at?: string | null;
          id?: string;
          item_id?: string | null;
          kind: Database['public']['Enums']['rental_kind'];
          location_id: string;
          started_at?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          customer_id?: string;
          ended_at?: string | null;
          id?: string;
          item_id?: string | null;
          kind?: Database['public']['Enums']['rental_kind'];
          location_id?: string;
          started_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'rentals_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rentals_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rentals_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rentals_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rentals_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rentals_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      scan_events: {
        Row: {
          action: Database['public']['Enums']['scan_action'];
          actor_id: string | null;
          created_at: string;
          from_location_id: string | null;
          from_status: Database['public']['Enums']['item_status'] | null;
          id: string;
          item_id: string | null;
          label_id: string | null;
          note: string | null;
          occurred_at: string;
          photo_id: string | null;
          subject_location_id: string | null;
          to_location_id: string | null;
          to_status: Database['public']['Enums']['item_status'] | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          action: Database['public']['Enums']['scan_action'];
          actor_id?: string | null;
          created_at?: string;
          from_location_id?: string | null;
          from_status?: Database['public']['Enums']['item_status'] | null;
          id?: string;
          item_id?: string | null;
          label_id?: string | null;
          note?: string | null;
          occurred_at?: string;
          photo_id?: string | null;
          subject_location_id?: string | null;
          to_location_id?: string | null;
          to_status?: Database['public']['Enums']['item_status'] | null;
          updated_at?: string;
        };
        Update: {
          action?: Database['public']['Enums']['scan_action'];
          actor_id?: string | null;
          created_at?: string;
          from_location_id?: string | null;
          from_status?: Database['public']['Enums']['item_status'] | null;
          id?: string;
          item_id?: string | null;
          label_id?: string | null;
          note?: string | null;
          occurred_at?: string;
          photo_id?: string | null;
          subject_location_id?: string | null;
          to_location_id?: string | null;
          to_status?: Database['public']['Enums']['item_status'] | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'scan_events_actor_id_fkey';
            columns: ['actor_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_from_location_id_fkey';
            columns: ['from_location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_from_location_id_fkey';
            columns: ['from_location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_label_id_fkey';
            columns: ['label_id'];
            isOneToOne: false;
            referencedRelation: 'labels';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_photo_id_fkey';
            columns: ['photo_id'];
            isOneToOne: false;
            referencedRelation: 'item_photos';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_subject_location_id_fkey';
            columns: ['subject_location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_subject_location_id_fkey';
            columns: ['subject_location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_to_location_id_fkey';
            columns: ['to_location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'scan_events_to_location_id_fkey';
            columns: ['to_location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      settings: {
        Row: {
          ai_suggestions_per_day: number;
          bin_intake_fee_cents: number;
          bin_price_cents: number;
          card_required: boolean;
          commission_rate_bps: number;
          created_at: string;
          ebay_enabled: boolean;
          facebook_enabled: boolean;
          free_rooms: number;
          free_things: number;
          home_arrive_days: number;
          home_minimum_price_cents: number;
          home_plan_price_cents: number;
          home_sale_fee_bps: number;
          home_sales_open: boolean;
          home_ship_days: number;
          host_booking_open: boolean;
          host_check_bins: number;
          host_check_days: number;
          host_check_hours: number;
          host_claim_days: number;
          host_max_bins: number;
          host_notice_host_days: number;
          host_notice_renter_days: number;
          host_share_bps: number;
          hosts_open: boolean;
          id: boolean;
          intake_fee_cents: number;
          minimum_price_cents: number;
          oversized_price_cents: number;
          payment_retry_days: number[];
          payout_minimum_cents: number;
          photo_suggestions: boolean;
          pickup_photo_lists: boolean;
          privacy_email: string | null;
          prorate_rentals: boolean;
          return_window_days: number;
          sales_tax_rate_bps: number;
          second_step_required: boolean;
          selling_open: boolean;
          shelf_price_cents: number;
          storage_open: boolean;
          storage_tax_rate_bps: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          ai_suggestions_per_day?: number;
          bin_intake_fee_cents?: number;
          bin_price_cents?: number;
          card_required?: boolean;
          commission_rate_bps?: number;
          created_at?: string;
          ebay_enabled?: boolean;
          facebook_enabled?: boolean;
          free_rooms?: number;
          free_things?: number;
          home_arrive_days?: number;
          home_minimum_price_cents?: number;
          home_plan_price_cents?: number;
          home_sale_fee_bps?: number;
          home_sales_open?: boolean;
          home_ship_days?: number;
          host_booking_open?: boolean;
          host_check_bins?: number;
          host_check_days?: number;
          host_check_hours?: number;
          host_claim_days?: number;
          host_max_bins?: number;
          host_notice_host_days?: number;
          host_notice_renter_days?: number;
          host_share_bps?: number;
          hosts_open?: boolean;
          id?: boolean;
          intake_fee_cents?: number;
          minimum_price_cents?: number;
          oversized_price_cents?: number;
          payment_retry_days?: number[];
          payout_minimum_cents?: number;
          photo_suggestions?: boolean;
          pickup_photo_lists?: boolean;
          privacy_email?: string | null;
          prorate_rentals?: boolean;
          return_window_days?: number;
          sales_tax_rate_bps?: number;
          second_step_required?: boolean;
          selling_open?: boolean;
          shelf_price_cents?: number;
          storage_open?: boolean;
          storage_tax_rate_bps?: number;
          updated_at?: string;
        };
        Update: {
          ai_suggestions_per_day?: number;
          bin_intake_fee_cents?: number;
          bin_price_cents?: number;
          card_required?: boolean;
          commission_rate_bps?: number;
          created_at?: string;
          ebay_enabled?: boolean;
          facebook_enabled?: boolean;
          free_rooms?: number;
          free_things?: number;
          home_arrive_days?: number;
          home_minimum_price_cents?: number;
          home_plan_price_cents?: number;
          home_sale_fee_bps?: number;
          home_sales_open?: boolean;
          home_ship_days?: number;
          host_booking_open?: boolean;
          host_check_bins?: number;
          host_check_days?: number;
          host_check_hours?: number;
          host_claim_days?: number;
          host_max_bins?: number;
          host_notice_host_days?: number;
          host_notice_renter_days?: number;
          host_share_bps?: number;
          hosts_open?: boolean;
          id?: boolean;
          intake_fee_cents?: number;
          minimum_price_cents?: number;
          oversized_price_cents?: number;
          payment_retry_days?: number[];
          payout_minimum_cents?: number;
          photo_suggestions?: boolean;
          pickup_photo_lists?: boolean;
          privacy_email?: string | null;
          prorate_rentals?: boolean;
          return_window_days?: number;
          sales_tax_rate_bps?: number;
          second_step_required?: boolean;
          selling_open?: boolean;
          shelf_price_cents?: number;
          storage_open?: boolean;
          storage_tax_rate_bps?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      site_members: {
        Row: {
          created_at: string;
          profile_id: string;
          site_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          profile_id: string;
          site_id: string;
        };
        Update: {
          created_at?: string;
          profile_id?: string;
          site_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'site_members_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'site_members_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'site_members_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      staff_members: {
        Row: {
          address: string | null;
          created_at: string;
          emergency_name: string | null;
          emergency_phone: string | null;
          ended_on: string | null;
          profile_id: string;
          site_id: string | null;
          started_on: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          created_at?: string;
          emergency_name?: string | null;
          emergency_phone?: string | null;
          ended_on?: string | null;
          profile_id: string;
          site_id?: string | null;
          started_on?: string;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          created_at?: string;
          emergency_name?: string | null;
          emergency_phone?: string | null;
          ended_on?: string | null;
          profile_id?: string;
          site_id?: string | null;
          started_on?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'staff_members_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: true;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'staff_members_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'staff_members_site_id_fkey';
            columns: ['site_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
        ];
      };
      staff_pay: {
        Row: {
          adjustment: number;
          adjustment_note: string | null;
          fixed_amount: number;
          hours_amount: number;
          id: string;
          minutes: number;
          paid_at: string;
          period_end: string;
          period_start: string;
          pickups: number;
          pickups_amount: number;
          profile_id: string;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          adjustment?: number;
          adjustment_note?: string | null;
          fixed_amount: number;
          hours_amount: number;
          id?: string;
          minutes: number;
          paid_at?: string;
          period_end: string;
          period_start: string;
          pickups: number;
          pickups_amount: number;
          profile_id: string;
          total?: never;
        };
        Update: {
          adjustment?: number;
          adjustment_note?: string | null;
          fixed_amount?: number;
          hours_amount?: number;
          id?: string;
          minutes?: number;
          paid_at?: string;
          period_end?: string;
          period_start?: string;
          pickups?: number;
          pickups_amount?: number;
          profile_id?: string;
          total?: never;
        };
        Relationships: [
          {
            foreignKeyName: 'staff_pay_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'staff_members';
            referencedColumns: ['profile_id'];
          },
        ];
      };
      staff_pay_rates: {
        Row: {
          created_at: string;
          effective_from: string;
          hourly_cents: number;
          per_period_cents: number;
          per_pickup_cents: number;
          profile_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          effective_from: string;
          hourly_cents?: number;
          per_period_cents?: number;
          per_pickup_cents?: number;
          profile_id: string;
        };
        Update: {
          created_at?: string;
          effective_from?: string;
          hourly_cents?: number;
          per_period_cents?: number;
          per_pickup_cents?: number;
          profile_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'staff_pay_rates_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'staff_members';
            referencedColumns: ['profile_id'];
          },
        ];
      };
      staff_shifts: {
        Row: {
          break_minutes: number;
          changed_at: string | null;
          created_at: string;
          ended_at: string | null;
          id: string;
          profile_id: string;
          started_at: string;
        };
        ComputedFields: never;
        Insert: {
          break_minutes?: number;
          changed_at?: string | null;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          profile_id: string;
          started_at?: string;
        };
        Update: {
          break_minutes?: number;
          changed_at?: string | null;
          created_at?: string;
          ended_at?: string | null;
          id?: string;
          profile_id?: string;
          started_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'staff_shifts_profile_id_fkey';
            columns: ['profile_id'];
            isOneToOne: false;
            referencedRelation: 'staff_members';
            referencedColumns: ['profile_id'];
          },
        ];
      };
      statement_entries: {
        Row: {
          entry_id: string;
          statement_id: string;
        };
        ComputedFields: never;
        Insert: {
          entry_id: string;
          statement_id: string;
        };
        Update: {
          entry_id?: string;
          statement_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'statement_entries_entry_id_fkey';
            columns: ['entry_id'];
            isOneToOne: true;
            referencedRelation: 'ledger_entries';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'statement_entries_statement_id_fkey';
            columns: ['statement_id'];
            isOneToOne: false;
            referencedRelation: 'statements';
            referencedColumns: ['id'];
          },
        ];
      };
      statements: {
        Row: {
          adjustments: number;
          amount_due: number;
          attempts: number;
          carried_in: number;
          claimed_at: string | null;
          commission: number;
          created_at: string;
          credit_applied: number;
          customer_id: string;
          id: string;
          intake: number;
          last_error: string | null;
          next_attempt_at: string | null;
          paid_at: string | null;
          period: string;
          sales: number;
          status: Database['public']['Enums']['statement_status'];
          storage: number;
          stripe_payment_intent_id: string | null;
          tax: number;
          total_charges: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          adjustments?: number;
          amount_due: number;
          attempts?: number;
          carried_in?: number;
          claimed_at?: string | null;
          commission?: number;
          created_at?: string;
          credit_applied: number;
          customer_id: string;
          id?: string;
          intake?: number;
          last_error?: string | null;
          next_attempt_at?: string | null;
          paid_at?: string | null;
          period: string;
          sales?: number;
          status: Database['public']['Enums']['statement_status'];
          storage?: number;
          stripe_payment_intent_id?: string | null;
          tax?: number;
          total_charges: number;
          updated_at?: string;
        };
        Update: {
          adjustments?: number;
          amount_due?: number;
          attempts?: number;
          carried_in?: number;
          claimed_at?: string | null;
          commission?: number;
          created_at?: string;
          credit_applied?: number;
          customer_id?: string;
          id?: string;
          intake?: number;
          last_error?: string | null;
          next_attempt_at?: string | null;
          paid_at?: string | null;
          period?: string;
          sales?: number;
          status?: Database['public']['Enums']['statement_status'];
          storage?: number;
          stripe_payment_intent_id?: string | null;
          tax?: number;
          total_charges?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'statements_customer_id_fkey';
            columns: ['customer_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      storefront_payments: {
        Row: {
          amount: number;
          buyer_token: string;
          created_at: string;
          item_id: string;
          order_id: string | null;
          outcome: string;
          stripe_checkout_session_id: string;
          stripe_payment_intent_id: string | null;
          stripe_refund_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          buyer_token: string;
          created_at?: string;
          item_id: string;
          order_id?: string | null;
          outcome: string;
          stripe_checkout_session_id: string;
          stripe_payment_intent_id?: string | null;
          stripe_refund_id?: string | null;
        };
        Update: {
          amount?: number;
          buyer_token?: string;
          created_at?: string;
          item_id?: string;
          order_id?: string | null;
          outcome?: string;
          stripe_checkout_session_id?: string;
          stripe_payment_intent_id?: string | null;
          stripe_refund_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'storefront_payments_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'storefront_payments_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'storefront_payments_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'storefront_payments_order_id_fkey';
            columns: ['order_id'];
            isOneToOne: false;
            referencedRelation: 'orders';
            referencedColumns: ['id'];
          },
        ];
      };
      stripe_events: {
        Row: {
          handled_at: string | null;
          id: string;
          received_at: string;
          type: string;
        };
        ComputedFields: never;
        Insert: {
          handled_at?: string | null;
          id: string;
          received_at?: string;
          type: string;
        };
        Update: {
          handled_at?: string | null;
          id?: string;
          received_at?: string;
          type?: string;
        };
        Relationships: [];
      };
      team_member_spaces: {
        Row: {
          location_id: string;
          team_member_id: string;
        };
        ComputedFields: never;
        Insert: {
          location_id: string;
          team_member_id: string;
        };
        Update: {
          location_id?: string;
          team_member_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: 'team_member_spaces_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'team_member_spaces_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'team_member_spaces_team_member_id_fkey';
            columns: ['team_member_id'];
            isOneToOne: false;
            referencedRelation: 'team_members';
            referencedColumns: ['id'];
          },
        ];
      };
      team_members: {
        Row: {
          email: string;
          everything: boolean;
          id: string;
          invited_at: string;
          joined_at: string | null;
          member_id: string | null;
          owner_id: string;
          removed_at: string | null;
          role: Database['public']['Enums']['team_role'];
        };
        ComputedFields: never;
        Insert: {
          email: string;
          everything?: boolean;
          id?: string;
          invited_at?: string;
          joined_at?: string | null;
          member_id?: string | null;
          owner_id: string;
          removed_at?: string | null;
          role: Database['public']['Enums']['team_role'];
        };
        Update: {
          email?: string;
          everything?: boolean;
          id?: string;
          invited_at?: string;
          joined_at?: string | null;
          member_id?: string | null;
          owner_id?: string;
          removed_at?: string | null;
          role?: Database['public']['Enums']['team_role'];
        };
        Relationships: [
          {
            foreignKeyName: 'team_members_member_id_fkey';
            columns: ['member_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'team_members_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
    };
    Views: {
      inventory: {
        Row: {
          bin_label_code: string | null;
          category: string | null;
          category_by: string | null;
          created_at: string;
          description: string | null;
          floor_price: number | null;
          id: string;
          kind: string | null;
          label_code: string | null;
          list_price: number | null;
          location_id: string | null;
          location_kind: Database['public']['Enums']['location_kind'] | null;
          location_name: string | null;
          owner_email: string | null;
          owner_id: string;
          owner_name: string | null;
          parent_location_name: string | null;
          search_text: string | null;
          size_category: Database['public']['Enums']['size_category'] | null;
          status: Database['public']['Enums']['item_status'];
          title: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'items_category_fkey';
            columns: ['category'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['slug'];
          },
          {
            foreignKeyName: 'items_kind_fkey';
            columns: ['kind'];
            isOneToOne: false;
            referencedRelation: 'category_kinds';
            referencedColumns: ['slug'];
          },
          {
            foreignKeyName: 'items_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'locations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'items_location_id_fkey';
            columns: ['location_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_sites';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'items_owner_id_fkey';
            columns: ['owner_id'];
            isOneToOne: false;
            referencedRelation: 'profiles';
            referencedColumns: ['id'];
          },
        ];
      };
      storefront_cities: {
        Row: {
          city: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
      storefront_items: {
        Row: {
          brand: string | null;
          category: string | null;
          category_name: string;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          depth_cm: number | null;
          description: string | null;
          height_cm: number | null;
          id: string;
          listed_at: string | null;
          model: string | null;
          photos: string[];
          pickup_city: string | null;
          price: number | null;
          shipping_cents: number | null;
          size_category: Database['public']['Enums']['size_category'] | null;
          small_photos: string[];
          title: string | null;
          updated_at: string | null;
          width_cm: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'items_category_fkey';
            columns: ['category'];
            isOneToOne: false;
            referencedRelation: 'categories';
            referencedColumns: ['slug'];
          },
        ];
      };
      storefront_questions: {
        Row: {
          answer: string | null;
          answered_at: string | null;
          id: string;
          item_id: string;
          question: string;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: 'item_questions_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'inventory';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_questions_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'items';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'item_questions_item_id_fkey';
            columns: ['item_id'];
            isOneToOne: false;
            referencedRelation: 'storefront_items';
            referencedColumns: ['id'];
          },
        ];
      };
      storefront_settings: {
        Row: {
          bin_intake_fee_cents: number;
          bin_price_cents: number;
          commission_rate_bps: number;
          free_rooms: number;
          free_things: number;
          home_arrive_days: number;
          home_plan_price_cents: number;
          home_ship_days: number;
          intake_fee_cents: number;
          oversized_price_cents: number;
          privacy_email: string | null;
          return_window_days: number;
          shelf_price_cents: number;
        };
        ComputedFields: never;
        Insert: {
          bin_intake_fee_cents?: number | null;
          bin_price_cents?: number | null;
          commission_rate_bps?: number | null;
          free_rooms?: number | null;
          free_things?: number | null;
          home_arrive_days?: number | null;
          home_plan_price_cents?: number | null;
          home_ship_days?: number | null;
          intake_fee_cents?: number | null;
          oversized_price_cents?: number | null;
          privacy_email?: string | null;
          return_window_days?: number | null;
          shelf_price_cents?: number | null;
        };
        Update: {
          bin_intake_fee_cents?: number | null;
          bin_price_cents?: number | null;
          commission_rate_bps?: number | null;
          free_rooms?: number | null;
          free_things?: number | null;
          home_arrive_days?: number | null;
          home_plan_price_cents?: number | null;
          home_ship_days?: number | null;
          intake_fee_cents?: number | null;
          oversized_price_cents?: number | null;
          privacy_email?: string | null;
          return_window_days?: number | null;
          shelf_price_cents?: number | null;
        };
        Relationships: [];
      };
      storefront_sites: {
        Row: {
          city: string | null;
          email: string | null;
          id: string;
          name: string;
          phone: string | null;
          pickup_price_cents: number | null;
        };
        ComputedFields: never;
        Insert: {
          city?: never;
          email?: never;
          id?: string | null;
          name?: string | null;
          phone?: never;
          pickup_price_cents?: number | null;
        };
        Update: {
          city?: never;
          email?: never;
          id?: string | null;
          name?: string | null;
          phone?: never;
          pickup_price_cents?: number | null;
        };
        Relationships: [];
      };
      storefront_sold: {
        Row: {
          category: string | null;
          id: string | null;
          title: string | null;
        };
        ComputedFields: never;
        Relationships: [];
      };
    };
    Functions: {
      accept_agreement: { Args: { p_version: number }; Returns: string };
      account_deletion_blockers: { Args: Record<PropertyKey, never>; Returns: string[] };
      add_host_helper: { Args: { p_email: string; p_name: string }; Returns: undefined };
      add_host_stay: {
        Args: { p_application_id: string; p_email: string; p_practice: boolean };
        Returns: string;
      };
      add_own_place: {
        Args: {
          p_id: string;
          p_kind: Database['public']['Enums']['location_kind'];
          p_label_code?: string;
          p_name: string;
          p_owner_id?: string;
          p_parent_id?: string;
          p_shared?: boolean;
        };
        Returns: undefined;
      };
      add_own_things: { Args: { p_location_id: string; p_things: Json }; Returns: undefined };
      add_receipt: {
        Args: { p_id: string; p_item_id: string; p_path: string };
        Returns: undefined;
      };
      add_to_host_claim: {
        Args: { p_claim_id: string; p_id: string; p_photos: string[]; p_words: string };
        Returns: undefined;
      };
      ai_access: { Args: { p_session: string; p_user: string }; Returns: string };
      ai_use_totals: { Args: { p_month: string }; Returns: Json };
      answer_host_check: {
        Args: { p_bin_id: string; p_check_id: string; p_photo: string; p_seal: string };
        Returns: undefined;
      };
      answer_host_visit: {
        Args: { p_visit_id: string; p_words?: string; p_yes: boolean };
        Returns: undefined;
      };
      answer_question: {
        Args: { p_answer: string; p_id: string; p_question: string };
        Returns: undefined;
      };
      answer_team_invitation: { Args: { p_accept: boolean; p_id: string }; Returns: undefined };
      approve_host: { Args: { p_id: string; p_note?: string }; Returns: undefined };
      ask_host: {
        Args: {
          p_application_id: string;
          p_bins: number;
          p_large: number;
          p_photos: string[];
          p_rules_version: number;
          p_starts_at: string;
          p_visit_id: string;
          p_what: string;
        };
        Returns: undefined;
      };
      ask_host_check: {
        Args: { p_application_id: string; p_practice: boolean };
        Returns: undefined;
      };
      ask_host_stop: { Args: { p_words: string }; Returns: undefined };
      ask_question: {
        Args: { p_email: string; p_id: string; p_item_id: string; p_question: string };
        Returns: undefined;
      };
      ask_second_look: { Args: { p_note: string }; Returns: undefined };
      ask_us_to_collect: { Args: { p_stay_id: string }; Returns: undefined };
      assign_delivery: {
        Args: { p_delivery_id: string; p_driver_id: string };
        Returns: {
          address: string;
          booked_by: string | null;
          created_at: string;
          customer_id: string;
          delivered_at: string | null;
          delivered_by: string | null;
          delivery_date: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          price_cents: number;
          received_by: string | null;
          site_id: string;
          status: Database['public']['Enums']['delivery_status'];
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'deliveries';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      assign_pickup: {
        Args: { p_driver_id: string; p_pickup_id: string };
        Returns: {
          address: string;
          booked_by: string | null;
          collected_by: string | null;
          collected_count: number | null;
          created_at: string;
          customer_id: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          pickup_date: string;
          price_cents: number;
          signed_off_at: string | null;
          signed_off_name: string | null;
          site_id: string;
          status: Database['public']['Enums']['pickup_status'];
          updated_at: string;
          window_id: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'pickups';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      begin_host_refund: {
        Args: {
          p_admin_id: string;
          p_amount_cents: number;
          p_charge_id: string;
          p_reason: string;
          p_refund_id: string;
        };
        Returns: string;
      };
      begin_payout: {
        Args: { p_admin_id: string; p_payout_id: string };
        Returns: {
          amount: number;
          payout_id: string;
          status: Database['public']['Enums']['payout_status'];
          stripe_account_id: string;
        }[];
      };
      bill_preview: { Args: { p_at?: string; p_customer_id?: string }; Returns: Json };
      bind_label: {
        Args: {
          p_code: string;
          p_target_id: string;
          p_target_type: Database['public']['Enums']['label_target'];
        };
        Returns: {
          assigned_at: string | null;
          batch_id: string | null;
          code: string;
          created_at: string;
          id: string;
          retired_at: string | null;
          target_id: string | null;
          target_type: Database['public']['Enums']['label_target'] | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'labels';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bins_to_deliver: {
        Args: { p_owner_id?: string };
        Returns: {
          id: string;
          name: string;
          price_cents: number;
          site_id: string;
          sold: number;
          things: string[];
        }[];
      };
      block_home_listing: { Args: { p_item_id: string; p_reason?: string }; Returns: undefined };
      block_host_person: { Args: { p_on: boolean; p_stay_id: string }; Returns: undefined };
      book_buyer_collection: {
        Args: { p_token: string; p_window_id: string };
        Returns: {
          created_at: string;
          customer_id: string | null;
          id: string;
          order_id: string | null;
          status: Database['public']['Enums']['booking_status'];
          updated_at: string;
          window_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'collection_bookings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      book_collection: {
        Args: { p_booking_id: string; p_item_ids: string[]; p_window_id: string };
        Returns: {
          created_at: string;
          customer_id: string | null;
          id: string;
          order_id: string | null;
          status: Database['public']['Enums']['booking_status'];
          updated_at: string;
          window_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'collection_bookings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      book_delivery: {
        Args: {
          p_address: string;
          p_bin_ids: string[];
          p_date: string;
          p_delivery_id: string;
          p_notes?: string;
          p_owner_id?: string;
        };
        Returns: {
          address: string;
          booked_by: string | null;
          created_at: string;
          customer_id: string;
          delivered_at: string | null;
          delivered_by: string | null;
          delivery_date: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          price_cents: number;
          received_by: string | null;
          site_id: string;
          status: Database['public']['Enums']['delivery_status'];
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'deliveries';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      book_drop_off: {
        Args: {
          p_items: Json;
          p_notes?: string;
          p_owner_id?: string;
          p_pickup_id: string;
          p_window_id: string;
        };
        Returns: {
          address: string;
          booked_by: string | null;
          collected_by: string | null;
          collected_count: number | null;
          created_at: string;
          customer_id: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          pickup_date: string;
          price_cents: number;
          signed_off_at: string | null;
          signed_off_name: string | null;
          site_id: string;
          status: Database['public']['Enums']['pickup_status'];
          updated_at: string;
          window_id: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'pickups';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      book_host_collection: {
        Args: { p_item_ids: string[]; p_starts_at: string; p_stay_id: string; p_visit_id: string };
        Returns: undefined;
      };
      book_pickup: {
        Args: {
          p_address: string;
          p_date: string;
          p_items: Json;
          p_notes?: string;
          p_owner_id?: string;
          p_pickup_id: string;
          p_site_id: string;
        };
        Returns: {
          address: string;
          booked_by: string | null;
          collected_by: string | null;
          collected_count: number | null;
          created_at: string;
          customer_id: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          pickup_date: string;
          price_cents: number;
          signed_off_at: string | null;
          signed_off_name: string | null;
          site_id: string;
          status: Database['public']['Enums']['pickup_status'];
          updated_at: string;
          window_id: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'pickups';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      bring_home: {
        Args: { p_item_id: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      buyer_collection_slots: {
        Args: { p_token: string };
        Returns: {
          ends_at: string;
          spots_left: number;
          starts_at: string;
          window_id: string;
        }[];
      };
      buyer_order: { Args: { p_token: string }; Returns: Json };
      buyer_says: {
        Args: { p_arrived: boolean; p_problem?: string; p_token: string };
        Returns: undefined;
      };
      caller_access: { Args: { p_aal: string; p_user: string }; Returns: Json };
      can_manage_item: { Args: { p_item_id: string; p_person_id: string }; Returns: boolean };
      cancel_collection: {
        Args: { p_booking_id: string };
        Returns: {
          created_at: string;
          customer_id: string | null;
          id: string;
          order_id: string | null;
          status: Database['public']['Enums']['booking_status'];
          updated_at: string;
          window_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'collection_bookings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_delivery: {
        Args: { p_delivery_id: string };
        Returns: {
          address: string;
          booked_by: string | null;
          created_at: string;
          customer_id: string;
          delivered_at: string | null;
          delivered_by: string | null;
          delivery_date: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          price_cents: number;
          received_by: string | null;
          site_id: string;
          status: Database['public']['Enums']['delivery_status'];
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'deliveries';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_host_visit: { Args: { p_visit_id: string; p_words?: string }; Returns: undefined };
      cancel_order: {
        Args: { p_order_id: string; p_reason: string; p_refund_id: string };
        Returns: {
          buyer_email: string | null;
          buyer_name: string | null;
          buyer_phone: string | null;
          buyer_token: string;
          channel: Database['public']['Enums']['sales_channel'];
          channel_fees: number;
          created_at: string;
          dispute_amount: number | null;
          dispute_due_at: string | null;
          dispute_id: string | null;
          dispute_status: string | null;
          external_order_id: string | null;
          id: string;
          item_id: string;
          refund_reason: string | null;
          refunded_at: string | null;
          return_window_days: number;
          return_window_ends_at: string | null;
          returned_at: string | null;
          sale_price: number;
          status: Database['public']['Enums']['order_status'];
          stripe_checkout_session_id: string | null;
          stripe_payment_intent_id: string | null;
          stripe_refund_id: string | null;
          stripe_refunds: NonNullable<Json>;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'orders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      cancel_own_thing_sale: {
        Args: { p_order_id: string; p_reason?: string };
        Returns: undefined;
      };
      cancel_pickup: {
        Args: { p_pickup_id: string };
        Returns: {
          address: string;
          booked_by: string | null;
          collected_by: string | null;
          collected_count: number | null;
          created_at: string;
          customer_id: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          pickup_date: string;
          price_cents: number;
          signed_off_at: string | null;
          signed_off_name: string | null;
          site_id: string;
          status: Database['public']['Enums']['pickup_status'];
          updated_at: string;
          window_id: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'pickups';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      change_own_place_kind: {
        Args: { p_id: string; p_kind: Database['public']['Enums']['location_kind'] };
        Returns: undefined;
      };
      change_team_member: {
        Args: {
          p_id: string;
          p_role: Database['public']['Enums']['team_role'];
          p_space_ids?: string[];
        };
        Returns: undefined;
      };
      channel_cursor: {
        Args: { p_channel: Database['public']['Enums']['sales_channel'] };
        Returns: string;
      };
      check_host_seal: {
        Args: { p_bin_id: string; p_visit_id: string; p_whole: boolean };
        Returns: undefined;
      };
      claim_emails: {
        Args: { p_limit?: number };
        Returns: {
          body: string;
          created_at: string;
          error: string | null;
          id: string;
          order_id: string | null;
          sent_at: string | null;
          subject: string;
          to_email: string;
          to_name: string | null;
        }[];
        SetofOptions: {
          from: '*';
          to: 'emails';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      claim_host_charges: {
        Args: { p_limit?: number };
        Returns: {
          account_id: string;
          again: boolean;
          amount_cents: number;
          attempt: number;
          first_try_at: string;
          host_cents: number;
          id: string;
          payment_method_id: string;
          period_from: string;
          stripe_customer_id: string;
        }[];
      };
      claim_listing_work: {
        Args: { p_channel: Database['public']['Enums']['sales_channel']; p_limit?: number };
        Returns: {
          city: string;
          description: string;
          ebay_location_key: string;
          external_id: string;
          goal: Database['public']['Enums']['listing_goal'];
          item_id: string;
          listing_id: string;
          offer_id: string;
          photos: string[];
          price: number;
          size_category: Database['public']['Enums']['size_category'];
          title: string;
          version: number;
        }[];
      };
      claim_notifications: {
        Args: { p_limit?: number };
        Returns: {
          body: string;
          created_at: string;
          devices: number | null;
          error: string | null;
          id: string;
          item_id: string | null;
          kind: Database['public']['Enums']['notification_kind'];
          sent_at: string | null;
          title: string;
          user_id: string;
        }[];
        SetofOptions: {
          from: '*';
          to: 'notifications';
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      claim_statement_charges: {
        Args: { p_limit?: number };
        Returns: {
          amount_due: number;
          attempt: number;
          customer_id: string;
          period: string;
          statement_id: string;
          stripe_customer_id: string;
          stripe_payment_method_id: string;
        }[];
      };
      clear_host_helper: {
        Args: { p_checked_on: string; p_expires_on: string; p_id: string };
        Returns: undefined;
      };
      clock_in: {
        Args: Record<PropertyKey, never>;
        Returns: {
          break_minutes: number;
          changed_at: string | null;
          created_at: string;
          ended_at: string | null;
          id: string;
          profile_id: string;
          started_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'staff_shifts';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      clock_out: {
        Args: { p_break_minutes?: number };
        Returns: {
          break_minutes: number;
          changed_at: string | null;
          created_at: string;
          ended_at: string | null;
          id: string;
          profile_id: string;
          started_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'staff_shifts';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      close_host_check: {
        Args: { p_id: string; p_right: boolean; p_words?: string };
        Returns: undefined;
      };
      close_host_claim: {
        Args: { p_claim_id: string; p_outcome: string; p_words: string };
        Returns: undefined;
      };
      close_host_report: { Args: { p_id: string; p_words: string }; Returns: undefined };
      close_sort: { Args: { p_sort_id: string; p_undo: boolean }; Returns: number };
      collection_slots: {
        Args: { p_item_id: string };
        Returns: {
          capacity: number;
          ends_at: string;
          id: string;
          spots_left: number;
          starts_at: string;
        }[];
      };
      complete_delivery: {
        Args: { p_delivery_id: string; p_name: string };
        Returns: {
          address: string;
          booked_by: string | null;
          created_at: string;
          customer_id: string;
          delivered_at: string | null;
          delivered_by: string | null;
          delivery_date: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          price_cents: number;
          received_by: string | null;
          site_id: string;
          status: Database['public']['Enums']['delivery_status'];
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'deliveries';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      complete_payout: {
        Args: { p_payout_id: string; p_transfer_id: string };
        Returns: {
          amount: number;
          created_at: string;
          customer_id: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          note: string | null;
          status: Database['public']['Enums']['payout_status'];
          stripe_transfer_id: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'payouts';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      confirm_email_code: { Args: { p_code: string; p_email: string }; Returns: string };
      confirm_host_visit: {
        Args: { p_problem?: string; p_right: boolean; p_visit_id: string };
        Returns: undefined;
      };
      count_host_trouble: { Args: Record<PropertyKey, never>; Returns: number };
      count_waiting_hosts: { Args: Record<PropertyKey, never>; Returns: number };
      create_label_batch: {
        Args: { p_count: number };
        Returns: {
          created_at: string;
          created_by: string | null;
          id: string;
          label_count: number;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'label_batches';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      customer_team: {
        Args: { p_customer_id: string };
        Returns: {
          email: string;
          id: string;
          joined: boolean;
          name: string;
          role: Database['public']['Enums']['team_role'];
          spaces: string[];
        }[];
      };
      delete_staff_shift: { Args: { p_id: string }; Returns: undefined };
      delete_things: { Args: { p_ids: string[] }; Returns: number };
      delivery_stops: { Args: { p_from: string; p_to?: string }; Returns: Json };
      describe_my_item: {
        Args: {
          p_brand: string;
          p_category: string;
          p_condition: Database['public']['Enums']['item_condition'];
          p_item_id: string;
        };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      door_scan: {
        Args: {
          p_item_id: string;
          p_label_code: string;
          p_pickup_id: string;
          p_size?: Database['public']['Enums']['size_category'];
          p_title?: string;
        };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      email_failed: { Args: { p_email_id: string; p_error: string }; Returns: undefined };
      end_host_move_out: { Args: { p_called_off?: boolean; p_id: string }; Returns: undefined };
      end_host_stay: { Args: { p_id: string }; Returns: undefined };
      erase_account: { Args: { p_customer_id: string }; Returns: undefined };
      facebook_done: {
        Args: { p_listing_id: string };
        Returns: {
          attempts: number;
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_id: string | null;
          goal: Database['public']['Enums']['listing_goal'];
          id: string;
          item_id: string;
          last_error: string | null;
          last_synced_at: string | null;
          next_attempt_at: string | null;
          offer_id: string | null;
          status: Database['public']['Enums']['listing_status'];
          synced_version: number | null;
          updated_at: string;
          url: string | null;
          version: number;
        };
        SetofOptions: {
          from: '*';
          to: 'listings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      facebook_posted: {
        Args: { p_listing_id: string; p_url: string };
        Returns: {
          attempts: number;
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_id: string | null;
          goal: Database['public']['Enums']['listing_goal'];
          id: string;
          item_id: string;
          last_error: string | null;
          last_synced_at: string | null;
          next_attempt_at: string | null;
          offer_id: string | null;
          status: Database['public']['Enums']['listing_status'];
          synced_version: number | null;
          updated_at: string;
          url: string | null;
          version: number;
        };
        SetofOptions: {
          from: '*';
          to: 'listings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fail_host_refund: { Args: { p_refund_id: string }; Returns: undefined };
      fail_payout: { Args: { p_error: string; p_payout_id: string }; Returns: undefined };
      fetch_from_host: {
        Args: {
          p_move_out_id: string;
          p_piece_id: string;
          p_seal_whole?: boolean;
          p_to_id?: string;
          p_words?: string;
        };
        Returns: undefined;
      };
      find_hosts: { Args: { p_bins: number; p_large: number }; Returns: Json };
      finish_host_training: { Args: { p_application_id: string }; Returns: undefined };
      finish_host_visit: { Args: { p_on?: boolean; p_visit_id: string }; Returns: undefined };
      finish_onboarding: { Args: Record<PropertyKey, never>; Returns: string };
      forget_stripe_event: { Args: { p_event_id: string }; Returns: undefined };
      get_host: { Args: { p_id: string }; Returns: Json };
      give_bin: {
        Args: { p_id: string; p_owner_id: string; p_shared: boolean };
        Returns: undefined;
      };
      give_host_notice: { Args: { p_on: boolean; p_stay_id: string }; Returns: undefined };
      give_thing: {
        Args: { p_item_id: string; p_owner_id: string; p_shared: boolean };
        Returns: undefined;
      };
      give_things: {
        Args: { p_ids: string[]; p_owner_id: string; p_shared: boolean };
        Returns: undefined;
      };
      hand_over: {
        Args: { p_item_code: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      handle_feedback: {
        Args: { p_id: string };
        Returns: {
          app_version: string | null;
          created_at: string;
          customer_id: string;
          handled_at: string | null;
          handled_by: string | null;
          id: string;
          message: string;
          screen: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'feedback';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      handover_check: { Args: { p_item_code: string }; Returns: Json };
      handover_unpaid: { Args: { p_item_code: string }; Returns: number };
      has_own_places: { Args: { p_person_id: string }; Returns: boolean };
      hide_host_review: {
        Args: { p_side: string; p_stay_id: string; p_why: string };
        Returns: undefined;
      };
      hide_question: { Args: { p_id: string }; Returns: undefined };
      hit_rate_limit: {
        Args: { p_key: string; p_max: number; p_seconds: number };
        Returns: boolean;
      };
      hold_host_charge: {
        Args: { p_attempt: number; p_charge_id: string; p_error: string };
        Returns: undefined;
      };
      home_listings_to_check: {
        Args: Record<PropertyKey, never>;
        Returns: {
          blocked_at: string;
          blocked_reason: string;
          item_id: string;
          listed_at: string;
          price_cents: number;
          seller: string;
          seller_id: string;
          shipping_cents: number;
          title: string;
        }[];
      };
      home_plan: {
        Args: { p_owner_id?: string };
        Returns: {
          cancels: boolean;
          currency: string;
          free_rooms: number;
          free_things: number;
          paid_until: string;
          price_cents: number;
          rooms: number;
          source: string;
          status: string;
          things: number;
          unlimited: boolean;
        }[];
      };
      home_refund_failed: { Args: { p_error: string; p_order_id: string }; Returns: undefined };
      home_refund_work: {
        Args: { p_limit?: number };
        Returns: {
          order_id: string;
          payment_intent_id: string;
          reason: string;
        }[];
      };
      host_add_bin: {
        Args: { p_bin_id: string; p_label_code: string; p_stay_id: string };
        Returns: undefined;
      };
      host_charge_customer: { Args: { p_charge_id: string }; Returns: string };
      host_free_times: { Args: { p_application_id: string }; Returns: Json };
      host_move_thing: {
        Args: { p_bin_id?: string; p_item_id: string; p_label_code?: string };
        Returns: undefined;
      };
      host_payments_to_look_at: { Args: Record<PropertyKey, never>; Returns: Json };
      host_photos_to_keep: { Args: { p_customer_id: string }; Returns: string[] };
      host_rename_thing: { Args: { p_item_id: string; p_title: string }; Returns: undefined };
      host_take_back: { Args: { p_item_id: string }; Returns: undefined };
      host_take_in: {
        Args: {
          p_bin_id?: string;
          p_item_id: string;
          p_label_code?: string;
          p_stay_id: string;
          p_title: string;
        };
        Returns: undefined;
      };
      host_trust: { Args: { p_application_id?: string }; Returns: Json };
      host_work: { Args: Record<PropertyKey, never>; Returns: Json };
      intake_item: {
        Args: {
          p_container_code: string;
          p_item_id: string;
          p_item_label_code?: string;
          p_owner_id: string;
          p_size: Database['public']['Enums']['size_category'];
          p_title?: string;
        };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      invite_to_team: {
        Args: {
          p_email: string;
          p_role: Database['public']['Enums']['team_role'];
          p_space_ids?: string[];
        };
        Returns: string;
      };
      item_owner_unpaid: { Args: { p_item_id: string }; Returns: number };
      item_site: { Args: { p_item_id: string }; Returns: Json };
      keep_stored: {
        Args: { p_item_id: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      label_own: {
        Args: {
          p_code: string;
          p_target_id: string;
          p_target_type: Database['public']['Enums']['label_target'];
        };
        Returns: undefined;
      };
      let_host_charge_go: { Args: { p_id: string }; Returns: undefined };
      list_hosts: { Args: Record<PropertyKey, never>; Returns: Json[] };
      list_item: {
        Args: { p_item_id: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      list_own_thing: {
        Args: {
          p_category: string;
          p_condition: Database['public']['Enums']['item_condition'];
          p_description: string;
          p_item_id: string;
          p_price: number;
          p_shipping: number;
          p_title: string;
        };
        Returns: undefined;
      };
      listing_failed: {
        Args: { p_error: string; p_listing_id: string; p_offer_id?: string; p_version: number };
        Returns: {
          attempts: number;
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_id: string | null;
          goal: Database['public']['Enums']['listing_goal'];
          id: string;
          item_id: string;
          last_error: string | null;
          last_synced_at: string | null;
          next_attempt_at: string | null;
          offer_id: string | null;
          status: Database['public']['Enums']['listing_status'];
          synced_version: number | null;
          updated_at: string;
          url: string | null;
          version: number;
        };
        SetofOptions: {
          from: '*';
          to: 'listings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      listing_photo_work: {
        Args: { p_limit?: number };
        Returns: {
          action: string;
          photo_id: string;
          storage_path: string;
        }[];
      };
      listing_synced: {
        Args: {
          p_external_id: string;
          p_listing_id: string;
          p_offer_id: string;
          p_url: string;
          p_version: number;
        };
        Returns: {
          attempts: number;
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_id: string | null;
          goal: Database['public']['Enums']['listing_goal'];
          id: string;
          item_id: string;
          last_error: string | null;
          last_synced_at: string | null;
          next_attempt_at: string | null;
          offer_id: string | null;
          status: Database['public']['Enums']['listing_status'];
          synced_version: number | null;
          updated_at: string;
          url: string | null;
          version: number;
        };
        SetofOptions: {
          from: '*';
          to: 'listings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      load_bin: {
        Args: { p_bin_code: string; p_load_id: string; p_pickup_id: string; p_things: Json };
        Returns: {
          bin_id: string;
          bin_name: string;
          created_at: string;
          created_by: string | null;
          id: string;
          pickup_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'pickup_loads';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      load_delivery_bin: { Args: { p_bin_code: string; p_delivery_id: string }; Returns: string };
      log_customer_found: { Args: { p_actor: string; p_customer: string }; Returns: undefined };
      log_customer_opened: { Args: { p_customer_id: string }; Returns: undefined };
      lookup_label: { Args: { p_code: string }; Returns: Json };
      make_own_labels: { Args: { p_count: number }; Returns: string };
      mark_listing_photo: {
        Args: { p_photo_id: string; p_published: boolean };
        Returns: undefined;
      };
      mark_photo_thumb: { Args: { p_photo_id: string; p_thumb_path: string }; Returns: undefined };
      mark_small_photo: { Args: { p_photo_id: string; p_small_path: string }; Returns: undefined };
      move_bin_to_shelf: { Args: { p_bin_code: string; p_shelf_code: string }; Returns: number };
      move_collection: {
        Args: { p_booking_id: string; p_window_id: string };
        Returns: {
          created_at: string;
          customer_id: string | null;
          id: string;
          order_id: string | null;
          status: Database['public']['Enums']['booking_status'];
          updated_at: string;
          window_id: string;
        };
        SetofOptions: {
          from: '*';
          to: 'collection_bookings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      move_host_visit: { Args: { p_starts_at: string; p_visit_id: string }; Returns: undefined };
      move_item: {
        Args: { p_item_id: string; p_new_label_code?: string; p_to_location_id: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      move_own_floor: { Args: { p_id: string; p_up: boolean }; Returns: undefined };
      move_own_place: { Args: { p_id: string; p_to_id: string }; Returns: undefined };
      move_own_thing: { Args: { p_item_id: string; p_location_id: string }; Returns: undefined };
      move_own_things: { Args: { p_ids: string[]; p_location_id: string }; Returns: undefined };
      my_host_money: { Args: Record<PropertyKey, never>; Returns: Json };
      my_host_storage: { Args: Record<PropertyKey, never>; Returns: Json };
      my_host_trust: { Args: Record<PropertyKey, never>; Returns: Json };
      my_hosting: { Args: Record<PropertyKey, never>; Returns: Json };
      my_openings: { Args: Record<PropertyKey, never>; Returns: Json };
      my_second_step: { Args: Record<PropertyKey, never>; Returns: string };
      my_sorting: { Args: { p_owner_id: string }; Returns: Json };
      my_spaces: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          kind: string;
          name: string;
          things: number;
        }[];
      };
      my_team: {
        Args: Record<PropertyKey, never>;
        Returns: {
          email: string;
          everything: boolean;
          id: string;
          joined: boolean;
          name: string;
          role: Database['public']['Enums']['team_role'];
          space_ids: string[];
        }[];
      };
      my_team_space: {
        Args: Record<PropertyKey, never>;
        Returns: {
          name: string;
          own: boolean;
          shared: boolean;
        }[];
      };
      name_team: { Args: { p_name: string }; Returns: undefined };
      open_host_claim: {
        Args: {
          p_asks_cents?: number;
          p_id: string;
          p_item_ids: string[];
          p_kind: string;
          p_photos: string[];
          p_stay_id: string;
          p_words: string;
        };
        Returns: undefined;
      };
      open_host_visit: { Args: { p_code: string; p_visit_id: string }; Returns: boolean };
      own_ebay_closed: { Args: { p_ebay_user_id: string; p_username: string }; Returns: number };
      own_ebay_connected: {
        Args: { p_ebay_user_id: string; p_token: string; p_user: string; p_username: string };
        Returns: undefined;
      };
      own_ebay_ended: {
        Args: { p_error?: string; p_item_id: string; p_user: string };
        Returns: undefined;
      };
      own_ebay_forget: { Args: { p_user: string }; Returns: undefined };
      own_ebay_item: { Args: { p_item_id: string; p_user: string }; Returns: Json };
      own_ebay_listed: {
        Args: {
          p_item_id: string;
          p_listing_id: string;
          p_mail: number;
          p_offer_id: string;
          p_pickup: boolean;
          p_postal_code: string;
          p_price: number;
          p_user: string;
        };
        Returns: undefined;
      };
      own_ebay_must_reconnect: { Args: { p_user: string }; Returns: undefined };
      own_ebay_read_until: { Args: { p_until: string; p_user: string }; Returns: undefined };
      own_ebay_returned: { Args: { p_state_hash: string; p_user: string }; Returns: boolean };
      own_ebay_sold: {
        Args: { p_order_id: string; p_price: number; p_sku: string; p_user: string };
        Returns: string;
      };
      own_ebay_start: { Args: { p_state_hash: string; p_user: string }; Returns: undefined };
      own_ebay_token: { Args: { p_user: string }; Returns: string };
      own_ebay_work: {
        Args: { p_limit?: number };
        Returns: {
          orders_until: string;
          profile_id: string;
          to_end: string[];
        }[];
      };
      own_places: {
        Args: { p_owner_id?: string };
        Returns: {
          depth: number;
          floor: number;
          height: number;
          id: string;
          kind: Database['public']['Enums']['location_kind'];
          label: string;
          level: number;
          levels: number;
          name: string;
          parent_id: string;
          photo_path: string;
          shared: boolean;
          slot: number;
          slots: number;
          things: number;
          width: number;
        }[];
      };
      own_places_owner: { Args: { p_person_id: string }; Returns: string };
      pause_host: { Args: { p_id: string; p_on: boolean; p_reason?: string }; Returns: undefined };
      pause_hosting: { Args: { p_on: boolean }; Returns: undefined };
      payout_summary: { Args: Record<PropertyKey, never>; Returns: Json };
      photo_thumb_work: {
        Args: { p_limit?: number };
        Returns: {
          photo_id: string;
          storage_path: string;
        }[];
      };
      pick_list: {
        Args: { p_date: string; p_site_id: string };
        Returns: {
          booking_id: string;
          item_id: string;
          label_code: string;
          locker: string;
          owner_name: string;
          place: string;
          place_kind: Database['public']['Enums']['location_kind'];
          pulled: boolean;
          shelf: string;
          size_category: Database['public']['Enums']['size_category'];
          status: Database['public']['Enums']['item_status'];
          title: string;
          window_starts_at: string;
        }[];
      };
      pickup_dates: { Args: { p_count?: number; p_site_id: string }; Returns: string[] };
      pickup_own_place: { Args: { p_id: string; p_on: boolean }; Returns: number };
      pickup_own_thing: { Args: { p_item_id: string; p_on: boolean }; Returns: undefined };
      pickup_own_things: { Args: { p_ids: string[]; p_on: boolean }; Returns: undefined };
      pickup_price: { Args: { p_site_id: string }; Returns: number };
      place_own_bin: {
        Args: { p_bins: Json; p_id: string; p_shelf_id: string; p_slots: number };
        Returns: undefined;
      };
      places_for_thing: {
        Args: { p_item_id: string };
        Returns: {
          depth: number;
          floor: number;
          height: number;
          id: string;
          kind: Database['public']['Enums']['location_kind'];
          label: string;
          level: number;
          levels: number;
          name: string;
          owner_id: string;
          parent_id: string;
          photo_path: string;
          shared: boolean;
          slot: number;
          slots: number;
          things: number;
          whose: string;
          width: number;
        }[];
      };
      places_for_things: {
        Args: { p_ids: string[] };
        Returns: {
          depth: number;
          floor: number;
          height: number;
          id: string;
          kind: Database['public']['Enums']['location_kind'];
          label: string;
          level: number;
          levels: number;
          name: string;
          owner_id: string;
          parent_id: string;
          photo_path: string;
          shared: boolean;
          slot: number;
          slots: number;
          things: number;
          whose: string;
          width: number;
        }[];
      };
      post_adjustment: {
        Args: {
          p_adjustment_id: string;
          p_amount: number;
          p_customer_id: string;
          p_reason: string;
        };
        Returns: string;
      };
      post_own_thing: {
        Args: { p_item_id: string; p_marketplace: string; p_site_name?: string };
        Returns: undefined;
      };
      publish_legal_document: {
        Args: {
          p_body: string;
          p_draft: boolean;
          p_kind: Database['public']['Enums']['legal_kind'];
          p_title: string;
        };
        Returns: number;
      };
      pull_item: {
        Args: { p_item_id: string; p_new_label_code?: string; p_shelf_code: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      put_back_item: {
        Args: { p_container_code: string; p_item_id: string; p_new_label_code?: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      receive_bin: { Args: { p_bin_code: string; p_shelf_code: string }; Returns: number };
      receive_item: {
        Args: { p_container_code: string; p_item_code: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_apple_plan: {
        Args: {
          p_account_token: string;
          p_caller: string;
          p_cancels: boolean;
          p_currency: string;
          p_ended_at?: string;
          p_original_id: string;
          p_period_end: string;
          p_price: number;
          p_sandbox: boolean;
          p_status: string;
        };
        Returns: string;
      };
      record_apple_plan_payment: {
        Args: {
          p_account_token: string;
          p_amount: number;
          p_currency: string;
          p_original_id: string;
          p_paid_at: string;
          p_refunded: number;
          p_transaction_id: string;
        };
        Returns: undefined;
      };
      record_card_dispute_won: {
        Args: { p_reference: string; p_stripe_customer_id: string };
        Returns: undefined;
      };
      record_card_reversal: {
        Args: {
          p_amount: number;
          p_description: string;
          p_reference: string;
          p_stripe_customer_id: string;
        };
        Returns: undefined;
      };
      record_ebay_order: {
        Args: {
          p_buyer_email: string;
          p_buyer_name: string;
          p_fees: number;
          p_item_id: string;
          p_order_id: string;
          p_price: number;
        };
        Returns: {
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_order_id: string;
          item_id: string | null;
          order_id: string | null;
          outcome: string;
        };
        SetofOptions: {
          from: '*';
          to: 'channel_orders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_facebook_sale: {
        Args: {
          p_buyer_name: string;
          p_buyer_phone: string;
          p_item_id: string;
          p_price: number;
          p_sale_id: string;
        };
        Returns: {
          buyer_email: string | null;
          buyer_name: string | null;
          buyer_phone: string | null;
          buyer_token: string;
          channel: Database['public']['Enums']['sales_channel'];
          channel_fees: number;
          created_at: string;
          dispute_amount: number | null;
          dispute_due_at: string | null;
          dispute_id: string | null;
          dispute_status: string | null;
          external_order_id: string | null;
          id: string;
          item_id: string;
          refund_reason: string | null;
          refunded_at: string | null;
          return_window_days: number;
          return_window_ends_at: string | null;
          returned_at: string | null;
          sale_price: number;
          status: Database['public']['Enums']['order_status'];
          stripe_checkout_session_id: string | null;
          stripe_payment_intent_id: string | null;
          stripe_refund_id: string | null;
          stripe_refunds: NonNullable<Json>;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'orders';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_home_payment: {
        Args: {
          p_amount: number;
          p_buyer_email: string;
          p_buyer_name: string;
          p_buyer_phone: string;
          p_buyer_token: string;
          p_item_id: string;
          p_payment_intent_id: string;
          p_session_id: string;
          p_ship_to: Json;
          p_shipping: number;
        };
        Returns: {
          amount: number;
          buyer_token: string;
          created_at: string;
          item_id: string;
          order_id: string | null;
          outcome: string;
          stripe_checkout_session_id: string;
          stripe_payment_intent_id: string | null;
          stripe_refund_id: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'storefront_payments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_home_plan: {
        Args: {
          p_cancels: boolean;
          p_ended_at?: string;
          p_period_end: string;
          p_price: number;
          p_status: string;
          p_stripe_customer_id: string;
          p_subscription_id: string;
        };
        Returns: undefined;
      };
      record_home_plan_money_back: {
        Args: { p_dispute?: string; p_payment_intent_id: string; p_refunded: number };
        Returns: boolean;
      };
      record_home_plan_payment: {
        Args: {
          p_amount: number;
          p_invoice_id: string;
          p_paid_at: string;
          p_payment_intent_id: string;
          p_subscription_id: string;
        };
        Returns: undefined;
      };
      record_host_check: {
        Args: {
          p_checked_on: string;
          p_expires_on?: string;
          p_id: string;
          p_kind: Database['public']['Enums']['host_check_kind'];
          p_note?: string;
          p_passed: boolean;
        };
        Returns: undefined;
      };
      record_host_dispute: {
        Args: { p_payment_intent_id: string; p_state: string };
        Returns: boolean;
      };
      record_host_failure: {
        Args: {
          p_attempt: number;
          p_charge_id: string;
          p_error: string;
          p_payment_intent_id: string;
        };
        Returns: undefined;
      };
      record_host_payment: {
        Args: { p_charge_id: string; p_payment_intent_id: string };
        Returns: undefined;
      };
      record_host_refund: {
        Args: {
          p_amount_cents: number;
          p_from_host: boolean;
          p_payment_intent_id: string;
          p_refund_id?: string;
          p_stripe_refund_id: string;
        };
        Returns: boolean;
      };
      record_order_dispute: {
        Args: {
          p_amount: number;
          p_dispute_id: string;
          p_due_at?: string;
          p_payment_intent_id: string;
          p_state: string;
        };
        Returns: boolean;
      };
      record_order_refund: {
        Args: { p_amount: number; p_payment_intent_id: string; p_refund_id: string };
        Returns: boolean;
      };
      record_staff_pay: {
        Args: {
          p_adjustment: number;
          p_note: string;
          p_period_start: string;
          p_profile_id: string;
          p_seen: number;
        };
        Returns: undefined;
      };
      record_statement_failure: {
        Args: {
          p_attempt?: number;
          p_error: string;
          p_payment_intent_id: string;
          p_statement_id: string;
        };
        Returns: {
          adjustments: number;
          amount_due: number;
          attempts: number;
          carried_in: number;
          claimed_at: string | null;
          commission: number;
          created_at: string;
          credit_applied: number;
          customer_id: string;
          id: string;
          intake: number;
          last_error: string | null;
          next_attempt_at: string | null;
          paid_at: string | null;
          period: string;
          sales: number;
          status: Database['public']['Enums']['statement_status'];
          storage: number;
          stripe_payment_intent_id: string | null;
          tax: number;
          total_charges: number;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'statements';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_statement_payment: {
        Args: { p_amount: number; p_payment_intent_id: string; p_statement_id: string };
        Returns: {
          adjustments: number;
          amount_due: number;
          attempts: number;
          carried_in: number;
          claimed_at: string | null;
          commission: number;
          created_at: string;
          credit_applied: number;
          customer_id: string;
          id: string;
          intake: number;
          last_error: string | null;
          next_attempt_at: string | null;
          paid_at: string | null;
          period: string;
          sales: number;
          status: Database['public']['Enums']['statement_status'];
          storage: number;
          stripe_payment_intent_id: string | null;
          tax: number;
          total_charges: number;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'statements';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_storefront_payment: {
        Args: {
          p_amount: number;
          p_buyer_email: string;
          p_buyer_name: string;
          p_buyer_phone: string;
          p_buyer_token: string;
          p_item_id: string;
          p_payment_intent_id: string;
          p_session_id: string;
        };
        Returns: {
          amount: number;
          buyer_token: string;
          created_at: string;
          item_id: string;
          order_id: string | null;
          outcome: string;
          stripe_checkout_session_id: string;
          stripe_payment_intent_id: string | null;
          stripe_refund_id: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'storefront_payments';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      record_storefront_refund: {
        Args: { p_refund_id: string; p_session_id: string };
        Returns: undefined;
      };
      refuse_host: { Args: { p_id: string; p_reason: string }; Returns: undefined };
      register_push_token: { Args: { p_platform: string; p_token: string }; Returns: undefined };
      reject_payout: { Args: { p_note: string; p_payout_id: string }; Returns: undefined };
      remove_customer_email: {
        Args: { p_customer_id: string; p_email: string };
        Returns: undefined;
      };
      remove_email: { Args: { p_email: string }; Returns: undefined };
      remove_host_helper: { Args: { p_id: string }; Returns: undefined };
      remove_own_place: { Args: { p_id: string }; Returns: undefined };
      remove_own_thing: { Args: { p_item_id: string }; Returns: undefined };
      remove_pickup_thing: { Args: { p_item_id: string; p_pickup_id: string }; Returns: undefined };
      remove_receipt: { Args: { p_id: string }; Returns: undefined };
      remove_staff: { Args: { p_profile_id: string }; Returns: undefined };
      remove_team_member: { Args: { p_id: string }; Returns: undefined };
      rename_own_place: { Args: { p_id: string; p_name: string }; Returns: undefined };
      rename_pickup_thing: {
        Args: { p_item_id: string; p_pickup_id: string; p_title: string };
        Returns: undefined;
      };
      reopen_pickup: { Args: { p_pickup_id: string }; Returns: undefined };
      report_host_person: {
        Args: { p_id: string; p_stay_id: string; p_words: string };
        Returns: undefined;
      };
      request_email_code: { Args: { p_email: string }; Returns: undefined };
      request_payout: {
        Args: { p_payout_id: string };
        Returns: {
          amount: number;
          created_at: string;
          customer_id: string;
          decided_at: string | null;
          decided_by: string | null;
          id: string;
          note: string | null;
          status: Database['public']['Enums']['payout_status'];
          stripe_transfer_id: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'payouts';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      reset_second_step: { Args: { p_profile_id: string }; Returns: undefined };
      retry_listing: {
        Args: { p_listing_id: string };
        Returns: {
          attempts: number;
          channel: Database['public']['Enums']['sales_channel'];
          created_at: string;
          external_id: string | null;
          goal: Database['public']['Enums']['listing_goal'];
          id: string;
          item_id: string;
          last_error: string | null;
          last_synced_at: string | null;
          next_attempt_at: string | null;
          offer_id: string | null;
          status: Database['public']['Enums']['listing_status'];
          synced_version: number | null;
          updated_at: string;
          url: string | null;
          version: number;
        };
        SetofOptions: {
          from: '*';
          to: 'listings';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      review_host_stay: {
        Args: { p_stars: number; p_stay_id: string; p_words?: string };
        Returns: undefined;
      };
      run_statements: { Args: { p_period?: string }; Returns: number };
      same_words: {
        Args: Record<PropertyKey, never>;
        Returns: {
          means: string;
          word: string;
        }[];
      };
      save_card: {
        Args: {
          p_brand: string;
          p_last4: string;
          p_payment_method_id: string;
          p_stripe_customer_id: string;
        };
        Returns: string;
      };
      save_estimates: { Args: { p_values: Json }; Returns: number };
      save_host_application: {
        Args: {
          p_about: string;
          p_address: string;
          p_bin_intake: number;
          p_bin_price: number;
          p_bins_max: number;
          p_key_holders: string;
          p_large_max: number;
          p_large_price: number;
          p_location_id: string;
          p_right_to_use: string;
          p_thing_intake: number;
          p_times: string;
        };
        Returns: undefined;
      };
      save_host_listing: { Args: { p_area: string; p_intro: string }; Returns: undefined };
      save_host_times: { Args: { p_times: Json }; Returns: undefined };
      save_listing_details: {
        Args: {
          p_brand: string;
          p_category: string;
          p_color?: string;
          p_condition: Database['public']['Enums']['item_condition'];
          p_condition_note: string;
          p_depth_cm: number;
          p_description: string;
          p_height_cm: number;
          p_item_id: string;
          p_model?: string;
          p_title: string;
          p_width_cm: number;
        };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      save_map: {
        Args: {
          p_cutouts?: Json;
          p_depth: number;
          p_door: string;
          p_places: Json;
          p_room_id: string;
          p_width: number;
        };
        Returns: undefined;
      };
      save_shelf: {
        Args: { p_bins: Json; p_levels: number; p_shelf_id: string; p_slots: number };
        Returns: undefined;
      };
      save_sorting: { Args: { p_values: Json }; Returns: number };
      save_staff_shift: {
        Args: {
          p_break_minutes: number;
          p_ended_at: string;
          p_id: string;
          p_profile_id: string;
          p_started_at: string;
        };
        Returns: undefined;
      };
      scan_item_into_bin: {
        Args: { p_bin_code: string; p_item_id: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      seal_host_bin: {
        Args: { p_bin_id: string; p_seal: string; p_visit_id: string };
        Returns: undefined;
      };
      search_shop: {
        Args: {
          p_category?: string;
          p_city?: string;
          p_conditions?: Database['public']['Enums']['item_condition'][];
          p_hide_mine?: boolean;
          p_max_price?: number;
          p_min_price?: number;
          p_page?: number;
          p_page_size?: number;
          p_query?: string;
          p_sizes?: Database['public']['Enums']['size_category'][];
          p_sort?: string;
        };
        Returns: Json;
      };
      sell_item: {
        Args: { p_floor_price: number; p_item_id: string; p_list_price: number };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      sell_own_thing: {
        Args: { p_item_id: string; p_marketplace?: string; p_price?: number; p_site_name?: string };
        Returns: undefined;
      };
      send_feedback: {
        Args: { p_app_version: string; p_id: string; p_message: string; p_screen: string };
        Returns: {
          app_version: string | null;
          created_at: string;
          customer_id: string;
          handled_at: string | null;
          handled_by: string | null;
          id: string;
          message: string;
          screen: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'feedback';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      send_own_thing: {
        Args: { p_carrier?: string; p_order_id: string; p_tracking?: string };
        Returns: undefined;
      };
      service_sites: {
        Args: Record<PropertyKey, never>;
        Returns: {
          address: string;
          city: string;
          id: string;
          name: string;
          pickup_weekdays: number[];
          timezone: string;
        }[];
      };
      set_ai_allowed: { Args: { p_allowed: boolean }; Returns: undefined };
      set_ai_unlimited: { Args: { p_customer_id: string; p_on: boolean }; Returns: undefined };
      set_channel_cursor: {
        Args: { p_channel: Database['public']['Enums']['sales_channel']; p_until: string };
        Returns: undefined;
      };
      set_early_access: { Args: { p_customer_id: string; p_on: boolean }; Returns: undefined };
      set_floor: { Args: { p_floor_id: string; p_location_id: string }; Returns: undefined };
      set_home_unlimited: { Args: { p_customer_id: string; p_on: boolean }; Returns: undefined };
      set_host_invited: { Args: { p_customer_id: string; p_on: boolean }; Returns: undefined };
      set_host_renter_invited: {
        Args: { p_customer_id: string; p_on: boolean };
        Returns: undefined;
      };
      set_intake_make: {
        Args: { p_brand: string; p_item_id: string; p_model: string };
        Returns: undefined;
      };
      set_item_category: {
        Args: { p_category: string; p_item_id: string; p_kind: string };
        Returns: undefined;
      };
      set_my_insurance_details: {
        Args: { p_bought_on: string; p_item_id: string; p_serial_number: string };
        Returns: undefined;
      };
      set_my_item_kind: {
        Args: { p_brand: string; p_category: string; p_item_id: string; p_model?: string };
        Returns: undefined;
      };
      set_my_main_photo: { Args: { p_item_id: string; p_photo_id: string }; Returns: undefined };
      set_my_replacement_cost: { Args: { p_cents: number; p_item_id: string }; Returns: undefined };
      set_my_sale_details: {
        Args: {
          p_asking_price: number;
          p_color: string;
          p_condition: Database['public']['Enums']['item_condition'];
          p_condition_note: string;
          p_item_id: string;
          p_lowest_price?: number;
        };
        Returns: undefined;
      };
      set_own_places: { Args: { p_customer_id: string; p_on: boolean }; Returns: undefined };
      set_payout_account: {
        Args: { p_account_id: string; p_customer_id: string; p_ready: boolean };
        Returns: undefined;
      };
      set_pickup_thing_make: {
        Args: { p_brand: string; p_item_id: string; p_model: string; p_pickup_id: string };
        Returns: undefined;
      };
      set_place_photo: { Args: { p_id: string; p_path?: string }; Returns: string };
      set_place_size: {
        Args: { p_depth?: number; p_height?: number; p_id: string; p_width?: number };
        Returns: undefined;
      };
      set_staff_job: {
        Args: {
          p_profile_id: string;
          p_role: Database['public']['Enums']['user_role'];
          p_site_id: string;
          p_started_on: string;
        };
        Returns: undefined;
      };
      set_staff_pay_rate: {
        Args: {
          p_from: string;
          p_hourly: number;
          p_per_period: number;
          p_per_pickup: number;
          p_profile_id: string;
        };
        Returns: undefined;
      };
      set_staff_sites: { Args: { p_profile_id: string; p_site_ids: string[] }; Returns: undefined };
      set_stripe_customer: {
        Args: { p_customer_id: string; p_stripe_customer_id: string };
        Returns: undefined;
      };
      set_thing_estimate: { Args: { p_cents: number; p_item_id: string }; Returns: undefined };
      set_thing_replacement: { Args: { p_cents: number; p_item_id: string }; Returns: undefined };
      set_thing_sorted: {
        Args: { p_category: string; p_item_id: string; p_kind: string };
        Returns: undefined;
      };
      set_user_role: {
        Args: { p_role: Database['public']['Enums']['user_role']; p_user_id: string };
        Returns: {
          ai_allowed: boolean | null;
          ai_answered_at: string | null;
          ai_unlimited: boolean;
          card_brand: string | null;
          card_last4: string | null;
          created_at: string;
          deleted_at: string | null;
          early_access: boolean;
          email: string | null;
          full_name: string | null;
          home_unlimited: boolean;
          host_invited: boolean;
          host_renter_invited: boolean;
          id: string;
          intake_fee_waived: boolean;
          onboarded_at: string | null;
          own_places: boolean;
          payouts_ready: boolean;
          phone: string | null;
          role: Database['public']['Enums']['user_role'];
          stripe_connect_account_id: string | null;
          stripe_customer_id: string | null;
          stripe_payment_method_id: string | null;
          team_name: string | null;
          updated_at: string;
        };
        SetofOptions: {
          from: '*';
          to: 'profiles';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      settle_home_sale: { Args: { p_order_id: string }; Returns: undefined };
      share_back: {
        Args: { p_role: Database['public']['Enums']['team_role']; p_team_id: string };
        Returns: string;
      };
      share_own_place: { Args: { p_id: string; p_shared: boolean }; Returns: undefined };
      sign_off_pickup: {
        Args: { p_count: number; p_name: string; p_pickup_id: string };
        Returns: {
          address: string;
          booked_by: string | null;
          collected_by: string | null;
          collected_count: number | null;
          created_at: string;
          customer_id: string;
          driver_id: string | null;
          id: string;
          notes: string | null;
          pickup_date: string;
          price_cents: number;
          signed_off_at: string | null;
          signed_off_name: string | null;
          site_id: string;
          status: Database['public']['Enums']['pickup_status'];
          updated_at: string;
          window_id: string | null;
        };
        SetofOptions: {
          from: '*';
          to: 'pickups';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      site_map: { Args: { p_site_id: string }; Returns: Json };
      sort_my_things: { Args: { p_owner_id: string }; Returns: number };
      staff_activity: {
        Args: { p_from: string; p_profile_id: string; p_to: string };
        Returns: Json;
      };
      staff_pay_period: { Args: { p_on?: string; p_profile_id: string }; Returns: Json };
      start_host_move_out: {
        Args: {
          p_application_id: string;
          p_collect_by: string;
          p_practice: boolean;
          p_reason: string;
        };
        Returns: undefined;
      };
      statement_stripe_customer: { Args: { p_statement_id: string }; Returns: string };
      stripe_event_first_seen: { Args: { p_event_id: string; p_type: string }; Returns: boolean };
      stripe_event_handled: { Args: { p_event_id: string }; Returns: undefined };
      tag_things: {
        Args: {
          p_add?: Database['public']['Enums']['thing_tag'][];
          p_ids: string[];
          p_remove?: Database['public']['Enums']['thing_tag'][];
        };
        Returns: undefined;
      };
      take_estimates: {
        Args: { p_max: number };
        Returns: {
          asked: string;
          brand: string;
          condition: Database['public']['Enums']['item_condition'];
          condition_note: string;
          item_id: string;
          model: string;
          size: Database['public']['Enums']['size_category'];
          title: string;
        }[];
      };
      take_out_of_storage: { Args: { p_item_id: string; p_mistake: boolean }; Returns: undefined };
      take_out_thing: { Args: { p_item_id: string; p_pickup_id: string }; Returns: undefined };
      take_sorting: { Args: { p_names: number; p_photos: number }; Returns: Json };
      team_changes: {
        Args: Record<PropertyKey, never>;
        Returns: {
          at: string;
          id: string;
          thing: string;
          what: string;
          who: string;
        }[];
      };
      team_second_steps: {
        Args: Record<PropertyKey, never>;
        Returns: {
          has_one: boolean;
          profile_id: string;
        }[];
      };
      teams_i_am_on: {
        Args: Record<PropertyKey, never>;
        Returns: {
          everything: boolean;
          id: string;
          joined: boolean;
          own: boolean;
          owner_id: string;
          owner_name: string;
          role: Database['public']['Enums']['team_role'];
          shared: boolean;
          team_name: string;
        }[];
      };
      teams_i_share_with: { Args: Record<PropertyKey, never>; Returns: string[] };
      things_go_to: {
        Args: { p_ids: string[] };
        Returns: {
          item_ids: string[];
          owner_id: string;
          place: number;
          shared: boolean;
          stored: number;
          whose: string;
        }[];
      };
      things_to_retrieve: {
        Args: { p_owner_id?: string };
        Returns: {
          item_id: string;
          site_id: string;
        }[];
      };
      try_host_charge_again: { Args: { p_id: string }; Returns: undefined };
      undo_own_sale: { Args: { p_item_id: string }; Returns: undefined };
      undo_staff_pay: { Args: { p_id: string }; Returns: undefined };
      unlist_own_thing: { Args: { p_item_id: string }; Returns: undefined };
      unpost_own_thing: { Args: { p_post_id: string }; Returns: undefined };
      update_my_item: {
        Args: { p_description: string; p_item_id: string; p_title: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      visit_times: {
        Args: { p_site_id: string };
        Returns: {
          capacity: number;
          ends_at: string;
          id: string;
          spots_left: number;
          starts_at: string;
        }[];
      };
      watch_home: { Args: Record<PropertyKey, never>; Returns: Json };
      whose_bin: { Args: { p_id: string }; Returns: Json };
      whose_bins: {
        Args: { p_owner_id?: string };
        Returns: {
          id: string;
          person_id: string;
          whose: string;
        }[];
      };
      whose_thing: { Args: { p_item_id: string }; Returns: Json };
      whose_things: {
        Args: { p_item_ids: string[] };
        Returns: {
          as_place: boolean;
          can_change: boolean;
          can_move: boolean;
          item_id: string;
          whose: string;
        }[];
      };
      withdraw_host_application: { Args: Record<PropertyKey, never>; Returns: undefined };
      withdraw_host_claim: { Args: { p_claim_id: string }; Returns: undefined };
      withdraw_item: {
        Args: { p_item_id: string };
        Returns: {
          brand: string | null;
          category: string | null;
          category_at: string | null;
          category_by: string | null;
          color: string | null;
          condition: Database['public']['Enums']['item_condition'] | null;
          condition_note: string | null;
          created_at: string;
          depth_cm: number | null;
          description: string | null;
          estimated_value: number | null;
          floor_price: number | null;
          height_cm: number | null;
          home_location_id: string | null;
          id: string;
          in_own_place: boolean;
          kind: string | null;
          label_id: string | null;
          list_price: number | null;
          listed_at: string | null;
          location_id: string | null;
          model: string | null;
          owner_id: string;
          removed_at: string | null;
          replacement_cost: number | null;
          shared: boolean;
          size_category: Database['public']['Enums']['size_category'] | null;
          sort_guesses: Json | null;
          sorted_in: string | null;
          status: Database['public']['Enums']['item_status'];
          tags: Database['public']['Enums']['thing_tag'][];
          title: string | null;
          to_storage_at: string | null;
          updated_at: string;
          width_cm: number | null;
        };
        SetofOptions: {
          from: '*';
          to: 'items';
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
    };
    Enums: {
      access_action: 'customer_opened' | 'customer_found' | 'sites_changed' | 'second_step_reset';
      ai_use_kind: 'suggestion' | 'photo_list' | 'photo_of_one' | 'price' | 'sorting';
      booking_status: 'booked' | 'completed' | 'cancelled';
      delivery_status: 'booked' | 'delivered' | 'cancelled';
      host_check_kind:
        | 'identity'
        | 'criminal_record'
        | 'right_to_use'
        | 'zoning'
        | 'insurance'
        | 'visit'
        | 'training'
        | 'key_holders';
      host_status: 'waiting' | 'approved' | 'refused' | 'withdrawn';
      item_condition: 'like_new' | 'very_good' | 'good' | 'worn';
      item_status:
        | 'expected'
        | 'in_transit'
        | 'stored'
        | 'for_sale'
        | 'sold'
        | 'handed_over'
        | 'return_requested'
        | 'ready'
        | 'returned';
      label_target: 'bin' | 'item' | 'bag' | 'shelf' | 'spot' | 'room';
      ledger_type:
        | 'storage'
        | 'intake'
        | 'sale_credit'
        | 'commission'
        | 'payment'
        | 'payout'
        | 'adjustment'
        | 'tax';
      legal_kind: 'agreement' | 'privacy' | 'buyer_terms';
      listing_goal: 'listed' | 'ended';
      listing_status: 'pending' | 'active' | 'ended' | 'failed';
      location_kind: 'region' | 'site' | 'floor' | 'locker' | 'shelf' | 'bin' | 'spot';
      location_zone: 'front' | 'back';
      notification_kind:
        | 'item_arrived'
        | 'item_sold'
        | 'item_ready'
        | 'statement_issued'
        | 'payment_failed'
        | 'payout_sent'
        | 'take_down'
        | 'item_listed'
        | 'buyer_question'
        | 'plan_ended'
        | 'delivery_loaded'
        | 'delivery_cancelled'
        | 'host_visit'
        | 'own_ebay';
      order_status: 'paid' | 'handed_over' | 'refunded';
      payout_status: 'requested' | 'approved' | 'paid' | 'rejected' | 'failed';
      photo_kind: 'customer_pre' | 'door_verification' | 'intake' | 'listing';
      pickup_status: 'booked' | 'collected' | 'cancelled';
      rental_kind: 'bin' | 'oversized' | 'shelf';
      sales_channel: 'storefront' | 'ebay' | 'facebook';
      scan_action:
        | 'label_bound'
        | 'created'
        | 'scanned_into_bin'
        | 'bin_moved'
        | 'moved_with_bin'
        | 'item_moved'
        | 'status_changed'
        | 'picked_up'
        | 'handed_over';
      size_category: 'small' | 'medium' | 'large' | 'oversized';
      statement_status: 'settled' | 'due' | 'processing' | 'paid' | 'failed' | 'carried_over';
      team_role: 'view' | 'manage';
      thing_tag: 'sell' | 'repair' | 'donate' | 'store' | 'recycle' | 'garbage';
      user_role: 'customer' | 'staff' | 'driver' | 'admin';
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      access_action: ['customer_opened', 'customer_found', 'sites_changed', 'second_step_reset'],
      ai_use_kind: ['suggestion', 'photo_list', 'photo_of_one', 'price', 'sorting'],
      booking_status: ['booked', 'completed', 'cancelled'],
      delivery_status: ['booked', 'delivered', 'cancelled'],
      host_check_kind: [
        'identity',
        'criminal_record',
        'right_to_use',
        'zoning',
        'insurance',
        'visit',
        'training',
        'key_holders',
      ],
      host_status: ['waiting', 'approved', 'refused', 'withdrawn'],
      item_condition: ['like_new', 'very_good', 'good', 'worn'],
      item_status: [
        'expected',
        'in_transit',
        'stored',
        'for_sale',
        'sold',
        'handed_over',
        'return_requested',
        'ready',
        'returned',
      ],
      label_target: ['bin', 'item', 'bag', 'shelf', 'spot', 'room'],
      ledger_type: [
        'storage',
        'intake',
        'sale_credit',
        'commission',
        'payment',
        'payout',
        'adjustment',
        'tax',
      ],
      legal_kind: ['agreement', 'privacy', 'buyer_terms'],
      listing_goal: ['listed', 'ended'],
      listing_status: ['pending', 'active', 'ended', 'failed'],
      location_kind: ['region', 'site', 'floor', 'locker', 'shelf', 'bin', 'spot'],
      location_zone: ['front', 'back'],
      notification_kind: [
        'item_arrived',
        'item_sold',
        'item_ready',
        'statement_issued',
        'payment_failed',
        'payout_sent',
        'take_down',
        'item_listed',
        'buyer_question',
        'plan_ended',
        'delivery_loaded',
        'delivery_cancelled',
        'host_visit',
        'own_ebay',
      ],
      order_status: ['paid', 'handed_over', 'refunded'],
      payout_status: ['requested', 'approved', 'paid', 'rejected', 'failed'],
      photo_kind: ['customer_pre', 'door_verification', 'intake', 'listing'],
      pickup_status: ['booked', 'collected', 'cancelled'],
      rental_kind: ['bin', 'oversized', 'shelf'],
      sales_channel: ['storefront', 'ebay', 'facebook'],
      scan_action: [
        'label_bound',
        'created',
        'scanned_into_bin',
        'bin_moved',
        'moved_with_bin',
        'item_moved',
        'status_changed',
        'picked_up',
        'handed_over',
      ],
      size_category: ['small', 'medium', 'large', 'oversized'],
      statement_status: ['settled', 'due', 'processing', 'paid', 'failed', 'carried_over'],
      team_role: ['view', 'manage'],
      thing_tag: ['sell', 'repair', 'donate', 'store', 'recycle', 'garbage'],
      user_role: ['customer', 'staff', 'driver', 'admin'],
    },
  },
} as const;
