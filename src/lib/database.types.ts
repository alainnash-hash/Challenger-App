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
      admin_audit: {
        Row: {
          action: string
          created_at: string
          details: NonNullable<Json>
          id: string
          staff_name: string
          target_id: string | null
          target_type: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          staff_name: string
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          staff_name?: string
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      admin_requests: {
        Row: {
          action: string
          body_hash: string | null
          created_at: string
          member_id: string | null
          request_id: string
          response: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          body_hash?: string | null
          created_at?: string
          member_id?: string | null
          request_id: string
          response?: Json | null
        }
        Update: {
          action?: string
          body_hash?: string | null
          created_at?: string
          member_id?: string | null
          request_id?: string
          response?: Json | null
        }
        Relationships: []
      }
      attendance_days: {
        Row: {
          kinds: string[]
          local_date: string
          member_id: string
          seq: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          kinds: string[]
          local_date: string
          member_id: string
          seq: number
          updated_at?: string
        }
        Update: {
          kinds?: string[]
          local_date?: string
          member_id?: string
          seq?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_days_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      away_workouts: {
        Row: {
          created_at: string
          local_date: string
          member_id: string
          workout: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          local_date: string
          member_id: string
          workout: string
        }
        Update: {
          created_at?: string
          local_date?: string
          member_id?: string
          workout?: string
        }
        Relationships: []
      }
      community_posts: {
        Row: {
          body: string
          created_at: string
          hidden_at: string | null
          hidden_by: string | null
          id: string
          member_id: string
          mission_id: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          member_id: string
          mission_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          member_id?: string
          mission_id?: string | null
        }
        Relationships: []
      }
      high_fives: {
        Row: {
          created_at: string
          member_id: string
          post_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          member_id: string
          post_id: string
        }
        Update: {
          created_at?: string
          member_id?: string
          post_id?: string
        }
        Relationships: []
      }
      holiday_weeks: {
        Row: {
          member_id: string
          season_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          member_id: string
          season_id: string
          week_start: string
        }
        Update: {
          member_id?: string
          season_id?: string
          week_start?: string
        }
        Relationships: []
      }
      mission_completions: {
        Row: {
          completed_on: string
          created_at: string
          member_id: string
          mission_id: string
          post_id: string | null
        }
        ComputedFields: never
        Insert: {
          completed_on: string
          created_at?: string
          member_id: string
          mission_id: string
          post_id?: string | null
        }
        Update: {
          completed_on?: string
          created_at?: string
          member_id?: string
          mission_id?: string
          post_id?: string | null
        }
        Relationships: []
      }
      season_members: {
        Row: {
          joined_at: string
          member_id: string
          season_id: string
        }
        ComputedFields: never
        Insert: {
          joined_at?: string
          member_id: string
          season_id: string
        }
        Update: {
          joined_at?: string
          member_id?: string
          season_id?: string
        }
        Relationships: []
      }
      season_missions: {
        Row: {
          alt_body: string | null
          alt_title: string | null
          body: string
          id: string
          place: string
          season_id: string
          title: string
          unlocks_on: string
          week: number
        }
        ComputedFields: never
        Insert: {
          alt_body?: string | null
          alt_title?: string | null
          body: string
          id?: string
          place: string
          season_id: string
          title: string
          unlocks_on: string
          week: number
        }
        Update: {
          alt_body?: string | null
          alt_title?: string | null
          body?: string
          id?: string
          place?: string
          season_id?: string
          title?: string
          unlocks_on?: string
          week?: number
        }
        Relationships: []
      }
      seasons: {
        Row: {
          away_per_week: number
          ends_on: string
          holiday_weeks_max: number
          id: string
          label: string
          mission_points: number
          name: string
          reward_text: string | null
          share_points: number
          slug: string
          starts_on: string
          target_sessions: number
        }
        ComputedFields: never
        Insert: {
          away_per_week: number
          ends_on: string
          holiday_weeks_max: number
          id?: string
          label: string
          mission_points: number
          name: string
          reward_text?: string | null
          share_points: number
          slug: string
          starts_on: string
          target_sessions: number
        }
        Update: {
          away_per_week?: number
          ends_on?: string
          holiday_weeks_max?: number
          id?: string
          label?: string
          mission_points?: number
          name?: string
          reward_text?: string | null
          share_points?: number
          slug?: string
          starts_on?: string
          target_sessions?: number
        }
        Relationships: []
      }
      share_claims: {
        Row: {
          created_at: string
          member_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          member_id: string
          week_start: string
        }
        Update: {
          created_at?: string
          member_id?: string
          week_start?: string
        }
        Relationships: []
      }
      members: {
        Row: {
          auth_user_id: string | null
          backfilled_at: string | null
          claim_token: string | null
          claimed_at: string | null
          clubfit_member_id: string | null
          created_at: string
          email: string
          entitlements: NonNullable<Json>
          entitlements_updated_at: string | null
          first_name: string | null
          id: string
          link_checked_at: string | null
          link_issue: string | null
          linked_at: string | null
          membership_seq: number
          membership_type: string | null
          nickname: string | null
          photo_consent: boolean
          show_on_leaderboard: boolean
          status: Database["public"]["Enums"]["member_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          backfilled_at?: string | null
          claim_token?: string | null
          claimed_at?: string | null
          clubfit_member_id?: string | null
          created_at?: string
          email: string
          entitlements?: NonNullable<Json>
          entitlements_updated_at?: string | null
          first_name?: string | null
          id?: string
          link_checked_at?: string | null
          link_issue?: string | null
          linked_at?: string | null
          membership_seq?: number
          membership_type?: string | null
          nickname?: string | null
          photo_consent?: boolean
          show_on_leaderboard?: boolean
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          backfilled_at?: string | null
          claim_token?: string | null
          claimed_at?: string | null
          clubfit_member_id?: string | null
          created_at?: string
          email?: string
          entitlements?: NonNullable<Json>
          entitlements_updated_at?: string | null
          first_name?: string | null
          id?: string
          link_checked_at?: string | null
          link_issue?: string | null
          linked_at?: string | null
          membership_seq?: number
          membership_type?: string | null
          nickname?: string | null
          photo_consent?: boolean
          show_on_leaderboard?: boolean
          status?: Database["public"]["Enums"]["member_status"]
          updated_at?: string
        }
        Relationships: []
      }
      membership_rules: {
        Row: {
          coaching_offer: string
          membership_type: string
          notes: string | null
          physio_offer: string
          show_recovery_missions: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          coaching_offer?: string
          membership_type: string
          notes?: string | null
          physio_offer?: string
          show_recovery_missions?: boolean
          updated_at?: string
        }
        Update: {
          coaching_offer?: string
          membership_type?: string
          notes?: string | null
          physio_offer?: string
          show_recovery_missions?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      points_ledger: {
        Row: {
          amount: number
          created_at: string
          id: string
          member_id: string
          reason: string
          source_id: string
          source_type: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          member_id: string
          reason: string
          source_id: string
          source_type: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          member_id?: string
          reason?: string
          source_id?: string
          source_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "points_ledger_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          core_checkins_per_week: number
          gym_name: string
          holiday_max_days: number
          id: boolean
          points_all_missions_bonus: number
          points_checkin: number
          points_core_mission: number
          points_recovery: number
          points_start_date: string | null
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          core_checkins_per_week?: number
          gym_name?: string
          holiday_max_days?: number
          id?: boolean
          points_all_missions_bonus?: number
          points_checkin?: number
          points_core_mission?: number
          points_recovery?: number
          points_start_date?: string | null
          timezone?: string
          updated_at?: string
        }
        Update: {
          core_checkins_per_week?: number
          gym_name?: string
          holiday_max_days?: number
          id?: boolean
          points_all_missions_bonus?: number
          points_checkin?: number
          points_core_mission?: number
          points_recovery?: number
          points_start_date?: string | null
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      sync_events: {
        Row: {
          event_id: string
          received_at: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          received_at?: string
        }
        Update: {
          event_id?: string
          received_at?: string
        }
        Relationships: []
      }
      weekly_streaks: {
        Row: {
          core_met: boolean
          holiday_protected: boolean
          member_id: string
          updated_at: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          core_met?: boolean
          holiday_protected?: boolean
          member_id: string
          updated_at?: string
          week_start: string
        }
        Update: {
          core_met?: boolean
          holiday_protected?: boolean
          member_id?: string
          updated_at?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_streaks_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      apply_attendance_days: { Args: { p_events: Json }; Returns: Json }
      apply_membership_changes: { Args: { p_events: Json }; Returns: Json }
      community_delete_post: { Args: { p_post: string }; Returns: Json }
      community_feed: {
        Args: { p_limit?: number }
        Returns: {
          body: string
          high_fived: boolean
          high_fives: number
          id: string
          initial: string
          mine: boolean
          mission_title: string | null
          name: string
          posted_at: string
        }[]
      }
      community_hide_post: { Args: { p_post: string; p_staff: string }; Returns: Json }
      community_high_five: { Args: { p_post: string }; Returns: Json }
      community_post: { Args: { p_body: string; p_mission?: string }; Returns: Json }
      survivor_claim_share: { Args: Record<PropertyKey, never>; Returns: Json }
      survivor_join: { Args: Record<PropertyKey, never>; Returns: Json }
      survivor_log_away: { Args: { p_workout: string }; Returns: Json }
      survivor_mark_gym_mission: { Args: { p_mission: string }; Returns: Json }
      survivor_set_holiday: { Args: { p_on: boolean }; Returns: Json }
      claim_member_number: {
        Args: { p_member_id: string; p_number: string; p_token: string }
        Returns: Json
      }
      current_member_id: { Args: Record<PropertyKey, never>; Returns: string }
      my_points_balance: { Args: Record<PropertyKey, never>; Returns: number }
      take_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      unlink_member: {
        Args: { p_member_id: string; p_request_id: string }
        Returns: Json
      }
    }
    Enums: {
      member_status: "pending_link" | "active" | "inactive"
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
      member_status: ["pending_link", "active", "inactive"],
    },
  },
} as const
