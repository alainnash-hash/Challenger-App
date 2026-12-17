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
          early_bird: boolean
          kinds: string[]
          local_date: string
          member_id: string
          recovery_from_log: boolean
          seq: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          early_bird?: boolean
          kinds: string[]
          local_date: string
          member_id: string
          recovery_from_log?: boolean
          seq: number
          updated_at?: string
        }
        Update: {
          early_bird?: boolean
          kinds?: string[]
          local_date?: string
          member_id?: string
          recovery_from_log?: boolean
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
        Relationships: [
          {
            foreignKeyName: "away_workouts_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      benchmark_entries: {
        Row: {
          created_at: string
          exercise_id: string
          id: string
          member_id: string
          note: string | null
          recorded_on: string
          reps: number | null
          shared_at: string | null
          shared_post_id: string | null
          value: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exercise_id: string
          id?: string
          member_id: string
          note?: string | null
          recorded_on: string
          reps?: number | null
          shared_at?: string | null
          shared_post_id?: string | null
          value: number
        }
        Update: {
          created_at?: string
          exercise_id?: string
          id?: string
          member_id?: string
          note?: string | null
          recorded_on?: string
          reps?: number | null
          shared_at?: string | null
          shared_post_id?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "benchmark_entries_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "benchmark_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "benchmark_entries_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "benchmark_entries_shared_post_id_fkey"
            columns: ["shared_post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      benchmark_exercises: {
        Row: {
          archived_at: string | null
          better: string
          created_at: string
          id: string
          member_id: string | null
          name: string
          slug: string | null
          sort: number
          unit: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          better: string
          created_at?: string
          id?: string
          member_id?: string | null
          name: string
          slug?: string | null
          sort?: number
          unit: string
        }
        Update: {
          archived_at?: string | null
          better?: string
          created_at?: string
          id?: string
          member_id?: string | null
          name?: string
          slug?: string | null
          sort?: number
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "benchmark_exercises_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      community_goal_progress: {
        Row: {
          as_of: string
          event_seq: number
          member_days: number
          month: string
          today: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          as_of: string
          event_seq?: number
          member_days: number
          month: string
          today?: number | null
          updated_at?: string
        }
        Update: {
          as_of?: string
          event_seq?: number
          member_days?: number
          month?: string
          today?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      community_goals: {
        Row: {
          awarded_at: string | null
          min_visits: number
          month: string
          reward: string
          target: number
        }
        ComputedFields: never
        Insert: {
          awarded_at?: string | null
          min_visits?: number
          month: string
          reward: string
          target: number
        }
        Update: {
          awarded_at?: string | null
          min_visits?: number
          month?: string
          reward?: string
          target?: number
        }
        Relationships: []
      }
      community_photos: {
        Row: {
          alt: string
          approved_at: string | null
          approved_by: string | null
          bytes: number
          confirmed_at: string
          created_at: string
          height: number
          member_id: string
          path: string
          photo_id: string
          post_id: string
          status: string
          thumb_path: string
          width: number
        }
        ComputedFields: never
        Insert: {
          alt: string
          approved_at?: string | null
          approved_by?: string | null
          bytes: number
          confirmed_at: string
          created_at?: string
          height: number
          member_id: string
          path: string
          photo_id: string
          post_id: string
          status?: string
          thumb_path: string
          width: number
        }
        Update: {
          alt?: string
          approved_at?: string | null
          approved_by?: string | null
          bytes?: number
          confirmed_at?: string
          created_at?: string
          height?: number
          member_id?: string
          path?: string
          photo_id?: string
          post_id?: string
          status?: string
          thumb_path?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "community_photos_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_photos_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: true
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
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
        Relationships: [
          {
            foreignKeyName: "community_posts_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_posts_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "season_missions"
            referencedColumns: ["id"]
          },
        ]
      }
      community_replies: {
        Row: {
          body: string
          created_at: string
          hidden_at: string | null
          hidden_by: string | null
          id: string
          member_id: string
          post_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          member_id: string
          post_id: string
        }
        Update: {
          body?: string
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          member_id?: string
          post_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_replies_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_replies_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      display_name_changes: {
        Row: {
          changed_at: string
          changed_by: string
          id: number
          member_id: string
          new_name: string | null
          old_name: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          id?: never
          member_id: string
          new_name?: string | null
          old_name?: string | null
        }
        Update: {
          changed_at?: string
          changed_by?: string
          id?: never
          member_id?: string
          new_name?: string | null
          old_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "display_name_changes_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      game_plan_goals: {
        Row: {
          created_at: string
          goals: string[]
          member_id: string
          season_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          goals: string[]
          member_id: string
          season_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          goals?: string[]
          member_id?: string
          season_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "game_plan_goals_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "game_plan_goals_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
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
        Relationships: [
          {
            foreignKeyName: "high_fives_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "high_fives_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      holiday_weeks: {
        Row: {
          ended_at: string | null
          member_id: string
          season_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          member_id: string
          season_id: string
          week_start: string
        }
        Update: {
          ended_at?: string | null
          member_id?: string
          season_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "holiday_weeks_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "holiday_weeks_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      member_badges: {
        Row: {
          badge: string
          earned_at: string
          member_id: string
          seen_at: string | null
        }
        ComputedFields: never
        Insert: {
          badge: string
          earned_at?: string
          member_id: string
          seen_at?: string | null
        }
        Update: {
          badge?: string
          earned_at?: string
          member_id?: string
          seen_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "member_badges_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      member_rewards: {
        Row: {
          earned_at: string
          given_at: string | null
          given_by: string | null
          id: string
          kind: string
          member_id: string
          ref: string
          reward: string
        }
        ComputedFields: never
        Insert: {
          earned_at?: string
          given_at?: string | null
          given_by?: string | null
          id?: string
          kind: string
          member_id: string
          ref: string
          reward: string
        }
        Update: {
          earned_at?: string
          given_at?: string | null
          given_by?: string | null
          id?: string
          kind?: string
          member_id?: string
          ref?: string
          reward?: string
        }
        Relationships: [
          {
            foreignKeyName: "member_rewards_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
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
      mission_completions: {
        Row: {
          completed_on: string
          created_at: string
          member_id: string
          mission_id: string
          post_id: string | null
          result_seconds: number | null
        }
        ComputedFields: never
        Insert: {
          completed_on: string
          created_at?: string
          member_id: string
          mission_id: string
          post_id?: string | null
          result_seconds?: number | null
        }
        Update: {
          completed_on?: string
          created_at?: string
          member_id?: string
          mission_id?: string
          post_id?: string | null
          result_seconds?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mission_completions_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mission_completions_mission_id_fkey"
            columns: ["mission_id"]
            isOneToOne: false
            referencedRelation: "season_missions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mission_completions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      non_competitors: {
        Row: {
          member_number: string
          reason: string
          set_at: string
          set_by: string
        }
        ComputedFields: never
        Insert: {
          member_number: string
          reason: string
          set_at?: string
          set_by: string
        }
        Update: {
          member_number?: string
          reason?: string
          set_at?: string
          set_by?: string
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
      profile_photos: {
        Row: {
          bytes: number
          member_id: string
          path: string
          photo_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bytes: number
          member_id: string
          path: string
          photo_id: string
          updated_at?: string
        }
        Update: {
          bytes?: number
          member_id?: string
          path?: string
          photo_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_photos_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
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
      recipe_shares: {
        Row: {
          created_at: string
          id: string
          member_id: string
          recipe_slug: string
          review_note: string | null
          review_state: string
          reviewed_at: string | null
          reviewed_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          member_id: string
          recipe_slug: string
          review_note?: string | null
          review_state?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          member_id?: string
          recipe_slug?: string
          review_note?: string | null
          review_state?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recipe_shares_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_shares_recipe_slug_fkey"
            columns: ["recipe_slug"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["slug"]
          },
        ]
      }
      recipes: {
        Row: {
          active: boolean
          created_at: string
          episode: number
          points: number
          slug: string
          title: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          episode: number
          points?: number
          slug: string
          title: string
        }
        Update: {
          active?: boolean
          created_at?: string
          episode?: number
          points?: number
          slug?: string
          title?: string
        }
        Relationships: []
      }
      recovery_log_seq: {
        Row: {
          id: boolean
          last: number
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          last?: number
        }
        Update: {
          id?: boolean
          last?: number
        }
        Relationships: []
      }
      referral_codes: {
        Row: {
          code: string
          created_at: string
          member_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          member_id: string
        }
        Update: {
          code?: string
          created_at?: string
          member_id?: string
        }
        Relationships: []
      }
      referral_invites: {
        Row: {
          confirmed_at: string | null
          consent_at: string
          created_at: string
          email: string | null
          expires_at: string
          first_name: string
          id: string
          joined_member_number: string | null
          joined_on: string | null
          last_name: string
          member_id: string
          mobile: string | null
          payout_given_at: string | null
          payout_given_by: string | null
          points: number | null
          state: string
          state_at: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          consent_at: string
          created_at?: string
          email?: string | null
          expires_at?: string
          first_name: string
          id?: string
          joined_member_number?: string | null
          joined_on?: string | null
          last_name: string
          member_id: string
          mobile?: string | null
          payout_given_at?: string | null
          payout_given_by?: string | null
          points?: number | null
          state?: string
          state_at?: string
        }
        Update: {
          confirmed_at?: string | null
          consent_at?: string
          created_at?: string
          email?: string | null
          expires_at?: string
          first_name?: string
          id?: string
          joined_member_number?: string | null
          joined_on?: string | null
          last_name?: string
          member_id?: string
          mobile?: string | null
          payout_given_at?: string | null
          payout_given_by?: string | null
          points?: number | null
          state?: string
          state_at?: string
        }
        Relationships: []
      }
      recovery_logs: {
        Row: {
          created_at: string
          day: string
          id: string
          member: string
          member_id: string | null
          removed_at: string | null
          removed_by: string | null
          seq: number
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day: string
          id?: string
          member: string
          member_id?: string | null
          removed_at?: string | null
          removed_by?: string | null
          seq: number
          source: string
        }
        Update: {
          created_at?: string
          day?: string
          id?: string
          member?: string
          member_id?: string | null
          removed_at?: string | null
          removed_by?: string | null
          seq?: number
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "recovery_logs_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      season_members: {
        Row: {
          joined_at: string
          member_id: string
          season_id: string
          singlet_size: string | null
        }
        ComputedFields: never
        Insert: {
          joined_at?: string
          member_id: string
          season_id: string
          singlet_size?: string | null
        }
        Update: {
          joined_at?: string
          member_id?: string
          season_id?: string
          singlet_size?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "season_members_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_members_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      season_missions: {
        Row: {
          alt_body: string | null
          alt_title: string | null
          archived_at: string | null
          body: string
          id: string
          place: string
          points: number | null
          proof: string | null
          season_id: string
          title: string
          unlocks_on: string
          week: number
        }
        ComputedFields: never
        Insert: {
          alt_body?: string | null
          alt_title?: string | null
          archived_at?: string | null
          body: string
          id?: string
          place: string
          points?: number | null
          proof?: string | null
          season_id: string
          title: string
          unlocks_on: string
          week: number
        }
        Update: {
          alt_body?: string | null
          alt_title?: string | null
          archived_at?: string | null
          body?: string
          id?: string
          place?: string
          points?: number | null
          proof?: string | null
          season_id?: string
          title?: string
          unlocks_on?: string
          week?: number
        }
        Relationships: [
          {
            foreignKeyName: "season_missions_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      season_winners: {
        Row: {
          awarded_at: string
          member_id: string
          points: number | null
          rank: number
          season_id: string
          sessions: number
        }
        ComputedFields: never
        Insert: {
          awarded_at?: string
          member_id: string
          points?: number | null
          rank: number
          season_id: string
          sessions: number
        }
        Update: {
          awarded_at?: string
          member_id?: string
          points?: number | null
          rank?: number
          season_id?: string
          sessions?: number
        }
        Relationships: [
          {
            foreignKeyName: "season_winners_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "season_winners_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      seasons: {
        Row: {
          away_per_week: number
          bonus_points: number[]
          ends_on: string
          holiday_weeks_max: number
          id: string
          label: string
          mission_points: number
          name: string
          opens_on: string | null
          prize_text: string | null
          reward_text: string | null
          share_points: number
          singlet_order_cutoff: string | null
          slug: string
          starts_on: string
          target_points: number
          target_sessions: number
          season_opens: string | null
          season_standings: {
            member_id: string
            mission_points: number
            opted_in: boolean
            points: number
            reached: string
            sessions: number
          } | null
        }
        ComputedFields: "season_opens" | "season_standings"
        Insert: {
          away_per_week: number
          bonus_points?: number[]
          ends_on: string
          holiday_weeks_max: number
          id?: string
          label: string
          mission_points: number
          name: string
          opens_on?: string | null
          prize_text?: string | null
          reward_text?: string | null
          share_points: number
          singlet_order_cutoff?: string | null
          slug: string
          starts_on: string
          target_points?: number
          target_sessions: number
        }
        Update: {
          away_per_week?: number
          bonus_points?: number[]
          ends_on?: string
          holiday_weeks_max?: number
          id?: string
          label?: string
          mission_points?: number
          name?: string
          opens_on?: string | null
          prize_text?: string | null
          reward_text?: string | null
          share_points?: number
          singlet_order_cutoff?: string | null
          slug?: string
          starts_on?: string
          target_points?: number
          target_sessions?: number
        }
        Relationships: []
      }
      security_event_drops: {
        Row: {
          count: number
          hour: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          hour: string
          kind: string
        }
        Update: {
          count?: number
          hour?: string
          kind?: string
        }
        Relationships: []
      }
      security_events: {
        Row: {
          at: string
          country: string | null
          counts: number[] | null
          detail: string | null
          id: number
          ip_hash: string | null
          kind: string
          subject: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          country?: string | null
          counts?: number[] | null
          detail?: string | null
          id?: never
          ip_hash?: string | null
          kind: string
          subject?: string | null
        }
        Update: {
          at?: string
          country?: string | null
          counts?: number[] | null
          detail?: string | null
          id?: never
          ip_hash?: string | null
          kind?: string
          subject?: string | null
        }
        Relationships: []
      }
      settings: {
        Row: {
          bonus_checkup_points: number
          bonus_coaching_points: number
          core_checkins_per_week: number
          gym_name: string
          holiday_max_days: number
          id: boolean
          photo_approval: string
          points_all_missions_bonus: number
          points_checkin: number
          points_core_mission: number
          points_recovery: number
          referral_card_on: boolean
          referral_join_points: number
          comeback_days: number
          comeback_points: number
          points_start_date: string | null
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bonus_checkup_points?: number
          bonus_coaching_points?: number
          core_checkins_per_week?: number
          gym_name?: string
          holiday_max_days?: number
          id?: boolean
          photo_approval?: string
          points_all_missions_bonus?: number
          points_checkin?: number
          points_core_mission?: number
          points_recovery?: number
          referral_card_on?: boolean
          referral_join_points?: number
          comeback_days?: number
          comeback_points?: number
          points_start_date?: string | null
          timezone?: string
          updated_at?: string
        }
        Update: {
          bonus_checkup_points?: number
          bonus_coaching_points?: number
          core_checkins_per_week?: number
          gym_name?: string
          holiday_max_days?: number
          id?: boolean
          photo_approval?: string
          points_all_missions_bonus?: number
          points_checkin?: number
          points_core_mission?: number
          points_recovery?: number
          referral_card_on?: boolean
          referral_join_points?: number
          comeback_days?: number
          comeback_points?: number
          points_start_date?: string | null
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      share_claims: {
        Row: {
          created_at: string
          id: string
          member_id: string
          review_note: string | null
          review_state: string
          reviewed_at: string | null
          reviewed_by: string | null
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          member_id: string
          review_note?: string | null
          review_state?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          week_start: string
        }
        Update: {
          created_at?: string
          id?: string
          member_id?: string
          review_note?: string | null
          review_state?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "share_claims_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_purge_queue: {
        Row: {
          attempts: number
          done_at: string | null
          last_error: string | null
          path: string
          queued_at: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          done_at?: string | null
          last_error?: string | null
          path: string
          queued_at?: string
          reason?: string
        }
        Update: {
          attempts?: number
          done_at?: string | null
          last_error?: string | null
          path?: string
          queued_at?: string
          reason?: string
        }
        Relationships: []
      }
      streak_milestones: {
        Row: {
          reward: string
          weeks: number
        }
        ComputedFields: never
        Insert: {
          reward: string
          weeks: number
        }
        Update: {
          reward?: string
          weeks?: number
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
      tv_announcements: {
        Row: {
          body: string
          created_at: string
          date_line: string | null
          ends_at: string
          id: string
          image: string | null
          image_label: string | null
          sort_order: number
          starts_at: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          date_line?: string | null
          ends_at: string
          id?: string
          image?: string | null
          image_label?: string | null
          sort_order?: number
          starts_at: string
          title: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          date_line?: string | null
          ends_at?: string
          id?: string
          image?: string | null
          image_label?: string | null
          sort_order?: number
          starts_at?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      tv_days: {
        Row: {
          all_time: NonNullable<Json>
          birthdays: NonNullable<Json>
          day: string
          event_seq: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          all_time: NonNullable<Json>
          birthdays: NonNullable<Json>
          day: string
          event_seq?: number
          updated_at?: string
        }
        Update: {
          all_time?: NonNullable<Json>
          birthdays?: NonNullable<Json>
          day?: string
          event_seq?: number
          updated_at?: string
        }
        Relationships: []
      }
      week_awards: {
        Row: {
          awarded_at: string
          season_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          awarded_at?: string
          season_id: string
          week_start: string
        }
        Update: {
          awarded_at?: string
          season_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_awards_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      week_winners: {
        Row: {
          awarded_at: string
          member_id: string
          points: number
          rank: number
          season_id: string
          sessions: number
          week_start: string
        }
        ComputedFields: never
        Insert: {
          awarded_at?: string
          member_id: string
          points: number
          rank: number
          season_id: string
          sessions: number
          week_start: string
        }
        Update: {
          awarded_at?: string
          member_id?: string
          points?: number
          rank?: number
          season_id?: string
          sessions?: number
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "week_winners_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "week_winners_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "seasons"
            referencedColumns: ["id"]
          },
        ]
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
      workout_assignments: {
        Row: {
          completed_at: string | null
          member_id: string
          workout_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          member_id: string
          workout_id: string
        }
        Update: {
          completed_at?: string | null
          member_id?: string
          workout_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_assignments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workout_assignments_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_exercises: {
        Row: {
          detail: string | null
          name: string
          position: number
          workout_id: string
        }
        ComputedFields: never
        Insert: {
          detail?: string | null
          name: string
          position: number
          workout_id: string
        }
        Update: {
          detail?: string | null
          name?: string
          position?: number
          workout_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_exercises_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_starts: {
        Row: {
          member_id: string
          started_at: string
          workout: string
        }
        ComputedFields: never
        Insert: {
          member_id: string
          started_at?: string
          workout: string
        }
        Update: {
          member_id?: string
          started_at?: string
          workout?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_starts_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      workouts: {
        Row: {
          archived_at: string | null
          coach_name: string
          created_at: string
          created_by: string
          due_on: string
          for_everyone: boolean
          id: string
          note: string | null
          points: number
          title: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          coach_name: string
          created_at?: string
          created_by: string
          due_on: string
          for_everyone?: boolean
          id?: string
          note?: string | null
          points: number
          title: string
        }
        Update: {
          archived_at?: string | null
          coach_name?: string
          created_at?: string
          created_by?: string
          due_on?: string
          for_everyone?: boolean
          id?: string
          note?: string | null
          points?: number
          title?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_challenge_complete: {
        Args: {
          p_member_number: string
          p_mission: string
          p_note: string
          p_staff: string
        }
        Returns: Json
      }
      admin_challenge_week: {
        Args: { p_limit?: number; p_state?: string; p_week: number }
        Returns: Json
      }
      admin_community_goal: { Args: { p_month?: string }; Returns: Json }
      admin_fam_signup_bonus: {
        Args: {
          p_guest_member_number: string
          p_member_number: string
          p_staff: string
        }
        Returns: Json
      }
      admin_game_plan: { Args: { p_member_number: string }; Returns: Json }
      admin_member_rewards: {
        Args: { p_limit: number; p_state: string }
        Returns: {
          earned_at: string
          given_at: string
          given_by: string
          id: string
          kind: string
          member_number: string
          ref: string
          reward: string
        }[]
      }
      admin_mission_archive: { Args: { p_id: string }; Returns: Json }
      admin_mission_save: {
        Args: {
          p_body: string
          p_id: string
          p_place: string
          p_points: number
          p_title: string
          p_week_start: string
        }
        Returns: Json
      }
      admin_photo_approve: {
        Args: { p_photo: string; p_staff: string }
        Returns: Json
      }
      admin_photo_delete: {
        Args: { p_photo: string; p_staff: string }
        Returns: Json
      }
      admin_photo_path: {
        Args: { p_photo: string }
        Returns: {
          path: string
        }[]
      }
      admin_referral_invite_step: {
        Args: { p_actor: string; p_id: string; p_joined_on: string | null; p_member_number: string | null; p_step: string }
        Returns: Json
      }
      admin_referral_invites: { Args: { p_limit: number; p_state: string }; Returns: Json }
      admin_referral_reward_step: { Args: { p_id: string; p_staff: string; p_step: string }; Returns: Json }
      admin_referral_rewards: { Args: { p_limit: number; p_state: string }; Returns: Json }
      close_expired_referral_invites: { Args: Record<PropertyKey, never>; Returns: number }
      admin_recovery_remove: {
        Args: { p_day: string; p_member_number: string }
        Returns: Json
      }
      admin_remove_profile_photo: {
        Args: { p_member_number: string }
        Returns: Json
      }
      admin_reset_display_name: {
        Args: { p_member_number: string; p_staff: string }
        Returns: Json
      }
      admin_reward_given: {
        Args: { p_id: string; p_staff: string }
        Returns: Json
      }
      admin_season_standings: {
        Args: Record<PropertyKey, never>
        Returns: {
          display_name: string
          member_number: string
          opted_in: boolean
          points: number
          prize_rank: number
          rank: number
          sessions: number
        }[]
      }
      admin_set_bonus_points: { Args: { p_points: number[] }; Returns: Json }
      admin_set_community_goal: {
        Args: {
          p_min_visits: number
          p_month: string
          p_reward: string
          p_target: number
        }
        Returns: Json
      }
      admin_set_competes: {
        Args: { p_competes: boolean; p_member_number: string; p_staff: string }
        Returns: Json
      }
      admin_share_claims: {
        Args: { p_limit: number; p_state: string }
        Returns: {
          claimed_at: string
          id: string
          kind: string
          member_number: string
          points: number
          recipe_title: string
          review_note: string
          review_state: string
          reviewed_at: string
          reviewed_by: string
          week_start: string
        }[]
      }
      admin_share_new_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      admin_share_review: {
        Args: {
          p_action: string
          p_actor: string
          p_id: string
          p_note: string
          p_request_id: string
        }
        Returns: Json
      }
      admin_week_standings: {
        Args: { p_week_start: string }
        Returns: {
          display_name: string
          member_number: string
          opted_in: boolean
          points: number
          prize_rank: number
          rank: number
          sessions: number
        }[]
      }
      admin_workout_archive: { Args: { p_id: string }; Returns: Json }
      admin_workout_create: {
        Args: {
          p_all: boolean
          p_coach: string
          p_due: string
          p_exercises: Json
          p_member_numbers: string[]
          p_note: string
          p_points: number
          p_staff: string
          p_title: string
        }
        Returns: Json
      }
      apply_attendance_days: { Args: { p_events: Json }; Returns: Json }
      apply_gym_month_totals: { Args: { p_events: Json }; Returns: Json }
      apply_membership_changes: { Args: { p_events: Json }; Returns: Json }
      apply_tv_today: { Args: { p_events: Json }; Returns: Json }
      award_badges_daily: { Args: Record<PropertyKey, never>; Returns: Json }
      award_community_goal: { Args: Record<PropertyKey, never>; Returns: Json }
      award_season_prizes: { Args: Record<PropertyKey, never>; Returns: Json }
      award_week_bonus: { Args: { p_week_start: string }; Returns: Json }
      away_refusal: {
        Args: {
          p_member: string
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_today: string
        }
        Returns: string
      }
      badge_counts: { Args: { p_member: string }; Returns: Json }
      badge_grant: {
        Args: { p_badge: string; p_member: string }
        Returns: boolean
      }
      badge_mark_seen: { Args: { p_badge: string }; Returns: Json }
      badge_rank: { Args: { p_badge: string }; Returns: number }
      badge_target: { Args: { p_badge: string }; Returns: number }
      badges_refresh_member: { Args: { p_member: string }; Returns: number }
      benchmark_add_exercise: {
        Args: { p_better: string; p_name: string; p_unit: string }
        Returns: Json
      }
      benchmark_beat_points: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      benchmark_delete_entry: { Args: { p_id: string }; Returns: Json }
      benchmark_format: {
        Args: { p_reps: number; p_unit: string; p_value: number }
        Returns: string
      }
      benchmark_list: { Args: Record<PropertyKey, never>; Returns: Json }
      benchmark_record: {
        Args: {
          p_exercise: string
          p_note: string
          p_reps: number
          p_value: number
        }
        Returns: Json
      }
      benchmark_share: { Args: { p_entry: string }; Returns: Json }
      benchmark_week1_baseline: {
        Args: {
          p_exercise: string
          p_from: string
          p_member: string
          p_mission: string
        }
        Returns: Json
      }
      board_rows: {
        Args: {
          p_member: string
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_week_start: string
        }
        Returns: {
          avatar: string
          initial: string
          me: boolean
          name: string
          points: number
          rank: number
          sessions: number
        }[]
      }
      claim_member_number: {
        Args: { p_member_id: string; p_number: string; p_token: string }
        Returns: Json
      }
      claim_recipe_share: { Args: { p_slug: string }; Returns: Json }
      community_delete_post: { Args: { p_post: string }; Returns: Json }
      community_delete_reply: { Args: { p_reply: string }; Returns: Json }
      community_feed: {
        Args: { p_limit?: number }
        Returns: {
          avatar: string
          badge: string
          body: string
          coach: boolean
          high_fived: boolean
          high_fives: number
          id: string
          initial: string
          mine: boolean
          mission_title: string
          name: string
          photo_alt: string
          photo_id: string
          photo_state: string
          posted_at: string
          replies: Json
          reply_count: number
        }[]
      }
      community_goal: { Args: Record<PropertyKey, never>; Returns: Json }
      community_hide_post: {
        Args: { p_post: string; p_staff: string }
        Returns: Json
      }
      community_hide_reply: {
        Args: { p_reply: string; p_staff: string }
        Returns: Json
      }
      community_high_five: { Args: { p_post: string }; Returns: Json }
      community_photo_access: {
        Args: { p_photo: string }
        Returns: {
          path: string
          thumb_path: string
        }[]
      }
      community_post: {
        Args: { p_body: string; p_mission?: string }
        Returns: Json
      }
      community_post_photo: {
        Args: {
          p_alt: string
          p_body: string
          p_bytes: number
          p_confirmed: boolean
          p_height: number
          p_mission: string
          p_photo_id: string
          p_width: number
        }
        Returns: Json
      }
      community_remove_photo: { Args: { p_photo: string }; Returns: Json }
      community_reply: {
        Args: { p_body: string; p_post: string }
        Returns: Json
      }
      complete_workout: { Args: { p_workout: string }; Returns: Json }
      current_member_id: { Args: Record<PropertyKey, never>; Returns: string }
      day_points: {
        Args: { p_date: string; p_kinds: string[] }
        Returns: number
      }
      display_name_problem: { Args: { p_name: string }; Returns: string }
      gym_today: { Args: Record<PropertyKey, never>; Returns: string }
      holiday_on: {
        Args: {
          p_member: string
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_today: string
        }
        Returns: boolean
      }
      i_compete: { Args: Record<PropertyKey, never>; Returns: boolean }
      last_week_winners: {
        Args: Record<PropertyKey, never>
        Returns: {
          initial: string
          me: boolean
          name: string
          points: number
          rank: number
          week_start: string
        }[]
      }
      leaderboard_season: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar: string
          initial: string
          me: boolean
          name: string
          points: number
          rank: number
          sessions: number
        }[]
      }
      leaderboard_week: {
        Args: { p_week_start: string }
        Returns: {
          avatar: string
          initial: string
          me: boolean
          name: string
          points: number
          rank: number
          sessions: number
        }[]
      }
      ledger_points: {
        Args: {
          p_from: string
          p_member?: string
          p_public: boolean
          p_to: string
          p_weekly: boolean
        }
        Returns: {
          member_id: string
          points: number
        }[]
      }
      member_best_badge: { Args: { p_member: string }; Returns: string }
      member_competes: { Args: { p_member: string }; Returns: boolean }
      member_current: { Args: { p_member: string }; Returns: boolean }
      mission_points: {
        Args: {
          p_mission: Omit<
            Database["public"]["Tables"]["season_missions"]["Row"],
            Database["public"]["Tables"]["season_missions"]["ComputedFields"]
          >
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
        }
        Returns: number
      }
      month_checkins: {
        Args: { p_member: string; p_month: string }
        Returns: number
      }
      month_gym_total: { Args: { p_month: string }; Returns: number }
      my_badges: { Args: Record<PropertyKey, never>; Returns: Json }
      my_home: {
        Args: {
          p_ledger_since: string
          p_ledger_sources: string[]
          p_season_from: string
        }
        Returns: Json
      }
      my_points_balance: { Args: Record<PropertyKey, never>; Returns: number }
      my_profile: { Args: Record<PropertyKey, never>; Returns: Json }
      my_referral_code: { Args: Record<PropertyKey, never>; Returns: Json }
      my_referral_invites: { Args: Record<PropertyKey, never>; Returns: Json }
      my_recovery_today: { Args: Record<PropertyKey, never>; Returns: Json }
      my_season_points: { Args: Record<PropertyKey, never>; Returns: number }
      own_season_points: {
        Args: {
          p_member: string
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
        }
        Returns: number
      }
      own_season_sessions: {
        Args: {
          p_member: string
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
        }
        Returns: number
      }
      photo_orphans: {
        Args: { p_grace_minutes?: number }
        Returns: {
          name: string
        }[]
      }
      photo_purge_hidden: { Args: { p_days?: number }; Returns: number }
      photo_purge_mark: {
        Args: { p_error?: string; p_ok: boolean; p_paths: string[] }
        Returns: number
      }
      photo_purge_pending: {
        Args: { p_limit?: number }
        Returns: {
          path: string
        }[]
      }
      profile_photo_access: {
        Args: { p_photo: string }
        Returns: {
          path: string
        }[]
      }
      range_standings: {
        Args: {
          p_from: string
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_to: string
          p_weekly?: boolean
        }
        Returns: {
          member_id: string
          mission_points: number
          opted_in: boolean
          points: number
          reached: string
          sessions: number
        }[]
      }
      reconcile_bonus: {
        Args: {
          p_from: string
          p_key: string
          p_kind: string
          p_member: string
          p_points: number
          p_to: string
        }
        Returns: undefined
      }
      reconcile_bonus_missions: {
        Args: { p_date: string; p_member: string }
        Returns: undefined
      }
      record_security_event: {
        Args: {
          p_country: string
          p_counts: number[]
          p_detail: string
          p_ip_hash: string
          p_kind: string
          p_subject: string
          p_user: string
        }
        Returns: undefined
      }
      record_streak_badges: { Args: { p_rows: Json }; Returns: Json }
      record_streak_rewards: { Args: { p_rows: Json }; Returns: Json }
      recovery_eligibility: { Args: { p_member: string }; Returns: string }
      recovery_log_today: { Args: { p_source: string }; Returns: Json }
      recovery_next_seq: { Args: Record<PropertyKey, never>; Returns: number }
      recovery_settle_day: {
        Args: { p_date: string; p_key: number; p_member: string }
        Returns: number
      }
      recovery_undo_today: { Args: Record<PropertyKey, never>; Returns: Json }
      referral_invite_target: { Args: { p_code: string }; Returns: Json }
      remove_profile_photo: { Args: Record<PropertyKey, never>; Returns: Json }
      submit_referral_invite: {
        Args: { p_code: string; p_email: string; p_first: string; p_last: string; p_mobile: string }
        Returns: Json
      }
      rewards_signed_in_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      running_season: {
        Args: { p_today: string }
        Returns: {
          away_per_week: number
          bonus_points: number[]
          ends_on: string
          holiday_weeks_max: number
          id: string
          label: string
          mission_points: number
          name: string
          opens_on: string | null
          prize_text: string | null
          reward_text: string | null
          share_points: number
          singlet_order_cutoff: string | null
          slug: string
          starts_on: string
          target_points: number
          target_sessions: number
        }
        SetofOptions: {
          from: "*"
          to: "seasons"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      season_mission_week: {
        Args: {
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_today: string
        }
        Returns: string
      }
      season_opens: {
        Args: {
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
        }
        Returns: string
      }
      season_standings: {
        Args: {
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
        }
        Returns: {
          member_id: string
          mission_points: number
          opted_in: boolean
          points: number
          reached: string
          sessions: number
        }[]
      }
      season_week_end: {
        Args: {
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_today: string
        }
        Returns: string
      }
      season_week_start: {
        Args: {
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_today: string
        }
        Returns: string
      }
      security_grants_report: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      security_signals: {
        Args: { p_known: string[]; p_per_kind: number; p_since: string }
        Returns: Json
      }
      security_try_date: { Args: { p_text: string }; Returns: string }
      set_display_name: { Args: { p_name: string }; Returns: Json }
      set_profile_photo: {
        Args: { p_bytes: number; p_photo_id: string }
        Returns: Json
      }
      set_singlet_size: { Args: { p_size: string }; Returns: Json }
      survivor_cancel_workout: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      survivor_claim_share: { Args: Record<PropertyKey, never>; Returns: Json }
      survivor_complete_challenge: {
        Args: { p_mission: string; p_seconds?: number }
        Returns: Json
      }
      survivor_finish_workout: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      survivor_join: { Args: Record<PropertyKey, never>; Returns: Json }
      survivor_log_away: { Args: { p_workout: string }; Returns: Json }
      survivor_mark_gym_mission: { Args: { p_mission: string }; Returns: Json }
      survivor_set_game_plan: { Args: { p_goals: string[] }; Returns: Json }
      survivor_set_holiday: { Args: { p_on: boolean }; Returns: Json }
      survivor_start_workout: { Args: { p_workout: string }; Returns: Json }
      take_rate_limit: {
        Args: { p_key: string; p_limit: number; p_window_seconds: number }
        Returns: boolean
      }
      tidy_display_name: { Args: { p_name: string }; Returns: string }
      tv_announcement_delete: { Args: { p_id: string }; Returns: boolean }
      tv_board: {
        Args: {
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_week_start: string
        }
        Returns: Json
      }
      tv_photo_path: { Args: { p_photo: string }; Returns: string }
      tv_shows: { Args: { p_member: string }; Returns: boolean }
      tv_snapshot: { Args: { p_now: string; p_today: string }; Returns: Json }
      unlink_member: {
        Args: { p_member_id: string; p_request_id: string }
        Returns: Json
      }
      week_standings: {
        Args: {
          p_season: Omit<
            Database["public"]["Tables"]["seasons"]["Row"],
            Database["public"]["Tables"]["seasons"]["ComputedFields"]
          >
          p_week_start: string
        }
        Returns: {
          member_id: string
          mission_points: number
          opted_in: boolean
          points: number
          reached: string
          sessions: number
        }[]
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
