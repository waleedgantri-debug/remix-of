export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      activity_log: {
        Row: {
          action: string
          amount: number | null
          created_at: string
          details: NonNullable<Json>
          entity_id: string | null
          entity_label: string | null
          entity_type: string
          id: string
          reason: string | null
          user_id: string | null
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          amount?: number | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_label?: string | null
          entity_type: string
          id?: string
          reason?: string | null
          user_id?: string | null
          user_name?: string | null
        }
        Update: {
          action?: string
          amount?: number | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_label?: string | null
          entity_type?: string
          id?: string
          reason?: string | null
          user_id?: string | null
          user_name?: string | null
        }
        Relationships: []
      }
      archived_carpets: {
        Row: {
          carpet_type_id: string | null
          carpet_type_name: string | null
          created_at: string
          id: string
          invoice_id: string
          length: number
          notes: string | null
          price_per_meter: number | null
          pricing_mode: Database["public"]["Enums"]["pricing_mode"]
          product_id: string | null
          quantity: number
          ready_at: string | null
          ready_quantity: number
          size_category: string | null
          status: Database["public"]["Enums"]["carpet_status"]
          total_meters: number
          total_price: number
          width: number
        }
        ComputedFields: never
        Insert: {
          carpet_type_id?: string | null
          carpet_type_name?: string | null
          created_at?: string
          id?: string
          invoice_id: string
          length: number
          notes?: string | null
          price_per_meter?: number | null
          pricing_mode?: Database["public"]["Enums"]["pricing_mode"]
          product_id?: string | null
          quantity?: number
          ready_at?: string | null
          ready_quantity?: number
          size_category?: string | null
          status?: Database["public"]["Enums"]["carpet_status"]
          total_meters: number
          total_price: number
          width: number
        }
        Update: {
          carpet_type_id?: string | null
          carpet_type_name?: string | null
          created_at?: string
          id?: string
          invoice_id?: string
          length?: number
          notes?: string | null
          price_per_meter?: number | null
          pricing_mode?: Database["public"]["Enums"]["pricing_mode"]
          product_id?: string | null
          quantity?: number
          ready_at?: string | null
          ready_quantity?: number
          size_category?: string | null
          status?: Database["public"]["Enums"]["carpet_status"]
          total_meters?: number
          total_price?: number
          width?: number
        }
        Relationships: []
      }
      archived_cash_transactions: {
        Row: {
          amount: number
          created_at: string
          id: string
          idempotency_key: string
          invoice_id: string | null
          kind: string
          note: string | null
          occurred_at: string
          payment_channel: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          id?: string
          idempotency_key: string
          invoice_id?: string | null
          kind?: string
          note?: string | null
          occurred_at?: string
          payment_channel?: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          idempotency_key?: string
          invoice_id?: string | null
          kind?: string
          note?: string | null
          occurred_at?: string
          payment_channel?: string
        }
        Relationships: []
      }
      archived_expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          description: string | null
          id: string
          spent_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          created_at?: string
          description?: string | null
          id?: string
          spent_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          spent_at?: string
        }
        Relationships: []
      }
      archived_invoices: {
        Row: {
          cancelled_at: string | null
          created_at: string
          customer_id: string
          delivered_at: string | null
          delivery_fee: number
          deposit_amount: number
          excel_row: number | null
          id: string
          invoice_number: number
          is_legacy: boolean
          notes: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_status: Database["public"]["Enums"]["payment_status"]
          ready_at: string | null
          shelf_location: string | null
          status: Database["public"]["Enums"]["invoice_status"]
          total_amount: number
          total_meters: number
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          created_at?: string
          customer_id: string
          delivered_at?: string | null
          delivery_fee?: number
          deposit_amount?: number
          excel_row?: number | null
          id?: string
          invoice_number?: number
          is_legacy?: boolean
          notes?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          ready_at?: string | null
          shelf_location?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total_amount?: number
          total_meters?: number
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string
          customer_id?: string
          delivered_at?: string | null
          delivery_fee?: number
          deposit_amount?: number
          excel_row?: number | null
          id?: string
          invoice_number?: number
          is_legacy?: boolean
          notes?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          ready_at?: string | null
          shelf_location?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total_amount?: number
          total_meters?: number
        }
        Relationships: []
      }
      backup_logs: {
        Row: {
          created_at: string
          created_by: string | null
          file_size_bytes: number
          id: string
          kind: string
          note: string | null
          record_counts: NonNullable<Json>
          status: string
          storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          file_size_bytes?: number
          id?: string
          kind?: string
          note?: string | null
          record_counts?: NonNullable<Json>
          status?: string
          storage_path?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          file_size_bytes?: number
          id?: string
          kind?: string
          note?: string | null
          record_counts?: NonNullable<Json>
          status?: string
          storage_path?: string | null
        }
        Relationships: []
      }
      backup_settings: {
        Row: {
          auto_daily_enabled: boolean
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_daily_enabled?: boolean
          id?: string
          updated_at?: string
        }
        Update: {
          auto_daily_enabled?: boolean
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      business_settings: {
        Row: {
          address: string | null
          business_name: string
          id: string
          invoice_design: NonNullable<Json>
          invoice_footer: string | null
          invoice_note: string | null
          invoice_reset_at: string | null
          invoice_terms: string | null
          logo_url: string | null
          manager_phone: string | null
          phone: string | null
          qr_caption: string | null
          ready_after_days: number
          support_phone: string | null
          undeliver_pin: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          business_name?: string
          id?: string
          invoice_design?: NonNullable<Json>
          invoice_footer?: string | null
          invoice_note?: string | null
          invoice_reset_at?: string | null
          invoice_terms?: string | null
          logo_url?: string | null
          manager_phone?: string | null
          phone?: string | null
          qr_caption?: string | null
          ready_after_days?: number
          support_phone?: string | null
          undeliver_pin?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_name?: string
          id?: string
          invoice_design?: NonNullable<Json>
          invoice_footer?: string | null
          invoice_note?: string | null
          invoice_reset_at?: string | null
          invoice_terms?: string | null
          logo_url?: string | null
          manager_phone?: string | null
          phone?: string | null
          qr_caption?: string | null
          ready_after_days?: number
          support_phone?: string | null
          undeliver_pin?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      carpet_types: {
        Row: {
          created_at: string
          id: string
          name: string
          price_per_meter: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          price_per_meter?: number
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          price_per_meter?: number
        }
        Relationships: []
      }
      carpets: {
        Row: {
          carpet_type_id: string | null
          carpet_type_name: string | null
          created_at: string
          id: string
          invoice_id: string
          length: number
          notes: string | null
          price_per_meter: number | null
          pricing_mode: Database["public"]["Enums"]["pricing_mode"]
          product_id: string | null
          quantity: number
          ready_at: string | null
          ready_quantity: number
          size_category: string | null
          status: Database["public"]["Enums"]["carpet_status"]
          total_meters: number
          total_price: number
          width: number
        }
        ComputedFields: never
        Insert: {
          carpet_type_id?: string | null
          carpet_type_name?: string | null
          created_at?: string
          id?: string
          invoice_id: string
          length: number
          notes?: string | null
          price_per_meter?: number | null
          pricing_mode?: Database["public"]["Enums"]["pricing_mode"]
          product_id?: string | null
          quantity?: number
          ready_at?: string | null
          ready_quantity?: number
          size_category?: string | null
          status?: Database["public"]["Enums"]["carpet_status"]
          total_meters: number
          total_price: number
          width: number
        }
        Update: {
          carpet_type_id?: string | null
          carpet_type_name?: string | null
          created_at?: string
          id?: string
          invoice_id?: string
          length?: number
          notes?: string | null
          price_per_meter?: number | null
          pricing_mode?: Database["public"]["Enums"]["pricing_mode"]
          product_id?: string | null
          quantity?: number
          ready_at?: string | null
          ready_quantity?: number
          size_category?: string | null
          status?: Database["public"]["Enums"]["carpet_status"]
          total_meters?: number
          total_price?: number
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "carpets_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_transactions: {
        Row: {
          amount: number
          created_at: string
          id: string
          idempotency_key: string
          invoice_id: string | null
          kind: string
          note: string | null
          occurred_at: string
          payment_channel: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          id?: string
          idempotency_key: string
          invoice_id?: string | null
          kind?: string
          note?: string | null
          occurred_at?: string
          payment_channel?: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          idempotency_key?: string
          invoice_id?: string | null
          kind?: string
          note?: string | null
          occurred_at?: string
          payment_channel?: string
        }
        Relationships: []
      }
      customers: {
        Row: {
          created_at: string
          id: string
          name: string
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          phone?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          phone?: string | null
        }
        Relationships: []
      }
      employees: {
        Row: {
          active: boolean
          base_salary: number
          created_at: string
          cycle_anchor_date: string
          full_name: string
          id: string
          phone: string | null
          profile_user_id: string | null
          start_date: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          base_salary?: number
          created_at?: string
          cycle_anchor_date?: string
          full_name: string
          id?: string
          phone?: string | null
          profile_user_id?: string | null
          start_date?: string
        }
        Update: {
          active?: boolean
          base_salary?: number
          created_at?: string
          cycle_anchor_date?: string
          full_name?: string
          id?: string
          phone?: string | null
          profile_user_id?: string | null
          start_date?: string
        }
        Relationships: []
      }
      expense_presets: {
        Row: {
          active: boolean
          created_at: string
          default_amount: number
          id: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          default_amount?: number
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          default_amount?: number
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          description: string | null
          id: string
          spent_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          created_at?: string
          description?: string | null
          id?: string
          spent_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          description?: string | null
          id?: string
          spent_at?: string
        }
        Relationships: []
      }
      invoice_number_counter: {
        Row: {
          next_number: number
          singleton: boolean
        }
        ComputedFields: never
        Insert: {
          next_number: number
          singleton?: boolean
        }
        Update: {
          next_number?: number
          singleton?: boolean
        }
        Relationships: []
      }
      invoices: {
        Row: {
          cancelled_at: string | null
          cashier_name: string | null
          cashier_user_id: string | null
          created_at: string
          customer_id: string
          delivered_at: string | null
          delivery_fee: number
          deposit_amount: number
          excel_row: number | null
          id: string
          invoice_number: number
          is_legacy: boolean
          notes: string | null
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_status: Database["public"]["Enums"]["payment_status"]
          ready_at: string | null
          shelf_location: string | null
          status: Database["public"]["Enums"]["invoice_status"]
          total_amount: number
          total_meters: number
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cashier_name?: string | null
          cashier_user_id?: string | null
          created_at?: string
          customer_id: string
          delivered_at?: string | null
          delivery_fee?: number
          deposit_amount?: number
          excel_row?: number | null
          id?: string
          invoice_number?: number
          is_legacy?: boolean
          notes?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          ready_at?: string | null
          shelf_location?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total_amount?: number
          total_meters?: number
        }
        Update: {
          cancelled_at?: string | null
          cashier_name?: string | null
          cashier_user_id?: string | null
          created_at?: string
          customer_id?: string
          delivered_at?: string | null
          delivery_fee?: number
          deposit_amount?: number
          excel_row?: number | null
          id?: string
          invoice_number?: number
          is_legacy?: boolean
          notes?: string | null
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          ready_at?: string | null
          shelf_location?: string | null
          status?: Database["public"]["Enums"]["invoice_status"]
          total_amount?: number
          total_meters?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      legacy_imports: {
        Row: {
          created_at: string
          id: string
          invoice_id: string | null
          original_number: string | null
          phone: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invoice_id?: string | null
          original_number?: string | null
          phone: string
        }
        Update: {
          created_at?: string
          id?: string
          invoice_id?: string | null
          original_number?: string | null
          phone?: string
        }
        Relationships: []
      }
      login_pins: {
        Row: {
          created_at: string
          label: string | null
          pin: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          label?: string | null
          pin: string
          user_id: string
        }
        Update: {
          created_at?: string
          label?: string | null
          pin?: string
          user_id?: string
        }
        Relationships: []
      }
      message_log: {
        Row: {
          body: string
          created_at: string
          id: string
          invoice_id: string | null
          kind: string
          phone: string
          status: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          invoice_id?: string | null
          kind: string
          phone: string
          status?: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          invoice_id?: string | null
          kind?: string
          phone?: string
          status?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          active: boolean
          created_at: string
          id: string
          is_default: boolean
          name: string
          pricing_mode: Database["public"]["Enums"]["pricing_mode"]
          sort_order: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          is_default?: boolean
          name: string
          pricing_mode?: Database["public"]["Enums"]["pricing_mode"]
          sort_order?: number
          unit_price?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          pricing_mode?: Database["public"]["Enums"]["pricing_mode"]
          sort_order?: number
          unit_price?: number
        }
        Relationships: []
      }
      profiles: {
        Row: {
          can_scan_qr: boolean
          created_at: string
          face_descriptor: number[] | null
          face_enabled: boolean
          face_enrolled_at: string | null
          full_name: string | null
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          can_scan_qr?: boolean
          created_at?: string
          face_descriptor?: number[] | null
          face_enabled?: boolean
          face_enrolled_at?: string | null
          full_name?: string | null
          id?: string
          user_id: string
        }
        Update: {
          can_scan_qr?: boolean
          created_at?: string
          face_descriptor?: number[] | null
          face_enabled?: boolean
          face_enrolled_at?: string | null
          full_name?: string | null
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      ratings: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          invoice_id: string
          stars: number
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          invoice_id: string
          stars: number
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          invoice_id?: string
          stars?: number
        }
        Relationships: []
      }
      salary_advances: {
        Row: {
          amount: number
          employee_id: string
          id: string
          note: string | null
          taken_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          employee_id: string
          id?: string
          note?: string | null
          taken_at?: string
        }
        Update: {
          amount?: number
          employee_id?: string
          id?: string
          note?: string | null
          taken_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_advances_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _actor_name: { Args: Record<PropertyKey, never>; Returns: string }
      auto_mark_ready_after_10_days: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      cancel_invoice_with_reason: {
        Args: { p_invoice_id: string; p_reason: string }
        Returns: undefined
      }
      create_cashier_invoice: { Args: { p_payload: Json }; Returns: Json }
      get_dashboard_stats: { Args: { p_range: string }; Returns: Json }
      get_next_invoice_number: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      get_public_invoice_status: {
        Args: { _invoice_id: string }
        Returns: {
          business_name: string
          carpets_ready: number
          carpets_total: number
          created_at: string
          delivered_at: string
          deposit_amount: number
          id: string
          invoice_number: number
          invoice_status: string
          logo_url: string
          payment_status: string
          ready_at: string
          support_phone: string
          total_amount: number
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      list_login_accounts: {
        Args: Record<PropertyKey, never>
        Returns: {
          full_name: string
          role: string
          user_id: string
        }[]
      }
      reserve_invoice_number_block: {
        Args: { p_count?: number }
        Returns: Json
      }
      restore_from_backup: { Args: { payload: Json }; Returns: Json }
      set_invoice_number_start: { Args: { p_next: number }; Returns: number }
      set_ready_after_days: { Args: { p_days: number }; Returns: number }
      update_invoice_total_with_reason: {
        Args: {
          p_invoice_id: string
          p_new_deposit: number
          p_new_meters: number
          p_new_total: number
          p_payment_method: Database["public"]["Enums"]["payment_method"]
          p_payment_status: Database["public"]["Enums"]["payment_status"]
          p_reason: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "worker" | "cashier" | "packer"
      carpet_status: "received" | "ready_for_delivery" | "delivered"
      invoice_status: "processing" | "ready" | "delivered" | "cancelled"
      payment_method: "cash" | "on_delivery"
      payment_status: "unpaid" | "partial" | "paid"
      pricing_mode: "per_sqm" | "per_unit" | "per_meter"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "worker", "cashier", "packer"],
      carpet_status: ["received", "ready_for_delivery", "delivered"],
      invoice_status: ["processing", "ready", "delivered", "cancelled"],
      payment_method: ["cash", "on_delivery"],
      payment_status: ["unpaid", "partial", "paid"],
      pricing_mode: ["per_sqm", "per_unit", "per_meter"],
    },
  },
} as const
