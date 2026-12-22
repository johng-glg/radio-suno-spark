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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      auth_rate_limits: {
        Row: {
          attempt_count: number | null
          blocked_until: string | null
          created_at: string | null
          id: string
          ip_address: unknown
          last_attempt: string | null
        }
        ComputedFields: never
        Insert: {
          attempt_count?: number | null
          blocked_until?: string | null
          created_at?: string | null
          id?: string
          ip_address: unknown
          last_attempt?: string | null
        }
        Update: {
          attempt_count?: number | null
          blocked_until?: string | null
          created_at?: string | null
          id?: string
          ip_address?: unknown
          last_attempt?: string | null
        }
        Relationships: []
      }
      playlist_songs: {
        Row: {
          added_at: string
          id: string
          playlist_id: string
          position: number
          song_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          id?: string
          playlist_id: string
          position?: number
          song_id: string
        }
        Update: {
          added_at?: string
          id?: string
          playlist_id?: string
          position?: number
          song_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "playlist_songs_playlist_id_fkey"
            columns: ["playlist_id"]
            isOneToOne: false
            referencedRelation: "playlists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "playlist_songs_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      playlists: {
        Row: {
          created_at: string
          id: string
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          favorite_genres: string[] | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          favorite_genres?: string[] | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          favorite_genres?: string[] | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      prompt_pools: {
        Row: {
          created_at: string
          id: string
          type: string
          value: string
          weight: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          type: string
          value: string
          weight?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          type?: string
          value?: string
          weight?: number | null
        }
        Relationships: []
      }
      prompt_templates: {
        Row: {
          created_at: string
          id: string
          template: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          template: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          template?: string
          updated_at?: string
        }
        Relationships: []
      }
      queue: {
        Row: {
          created_at: string
          id: string
          position: number
          song_id: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          position: number
          song_id: string
          status?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          position?: number
          song_id?: string
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "queue_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: true
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      songs: {
        Row: {
          commissioned_by: string | null
          created_at: string
          description: string | null
          genre: string
          holiday: string | null
          id: string
          image_url: string | null
          is_public: boolean | null
          mood: string | null
          original_song_id: string | null
          prompt: string
          requested_by: string | null
          resubmission_succeeded_at: string | null
          resubmitted_at: string | null
          station_id: string | null
          status: string
          storage_path: string | null
          suno_id: string | null
          title: string | null
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          commissioned_by?: string | null
          created_at?: string
          description?: string | null
          genre: string
          holiday?: string | null
          id?: string
          image_url?: string | null
          is_public?: boolean | null
          mood?: string | null
          original_song_id?: string | null
          prompt: string
          requested_by?: string | null
          resubmission_succeeded_at?: string | null
          resubmitted_at?: string | null
          station_id?: string | null
          status?: string
          storage_path?: string | null
          suno_id?: string | null
          title?: string | null
          updated_at?: string
          url?: string | null
        }
        Update: {
          commissioned_by?: string | null
          created_at?: string
          description?: string | null
          genre?: string
          holiday?: string | null
          id?: string
          image_url?: string | null
          is_public?: boolean | null
          mood?: string | null
          original_song_id?: string | null
          prompt?: string
          requested_by?: string | null
          resubmission_succeeded_at?: string | null
          resubmitted_at?: string | null
          station_id?: string | null
          status?: string
          storage_path?: string | null
          suno_id?: string | null
          title?: string | null
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "songs_original_song_id_fkey"
            columns: ["original_song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      station_plays: {
        Row: {
          created_at: string
          id: string
          signal: string
          song_id: string
          station_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          signal: string
          song_id: string
          station_id: string
        }
        Update: {
          created_at?: string
          id?: string
          signal?: string
          song_id?: string
          station_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "station_plays_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "station_plays_station_id_fkey"
            columns: ["station_id"]
            isOneToOne: false
            referencedRelation: "stations"
            referencedColumns: ["id"]
          },
        ]
      }
      stations: {
        Row: {
          created_at: string
          genres: string[]
          holiday: string | null
          id: string
          instrumental: boolean
          last_tuned_at: string | null
          mood: string | null
          name: string
          taste: NonNullable<Json>
          updated_at: string
          user_id: string
          wildcard: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          genres?: string[]
          holiday?: string | null
          id?: string
          instrumental?: boolean
          last_tuned_at?: string | null
          mood?: string | null
          name?: string
          taste?: NonNullable<Json>
          updated_at?: string
          user_id: string
          wildcard?: boolean
        }
        Update: {
          created_at?: string
          genres?: string[]
          holiday?: string | null
          id?: string
          instrumental?: boolean
          last_tuned_at?: string | null
          mood?: string | null
          name?: string
          taste?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          wildcard?: boolean
        }
        Relationships: []
      }
      user_preferences: {
        Row: {
          created_at: string
          excluded_instruments: string[] | null
          excluded_moods: string[] | null
          generate_when_exhausted: boolean | null
          id: string
          updated_at: string
          user_id: string | null
          wild_card_mode: boolean | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          excluded_instruments?: string[] | null
          excluded_moods?: string[] | null
          generate_when_exhausted?: boolean | null
          id?: string
          updated_at?: string
          user_id?: string | null
          wild_card_mode?: boolean | null
        }
        Update: {
          created_at?: string
          excluded_instruments?: string[] | null
          excluded_moods?: string[] | null
          generate_when_exhausted?: boolean | null
          id?: string
          updated_at?: string
          user_id?: string | null
          wild_card_mode?: boolean | null
        }
        Relationships: []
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
          role?: Database["public"]["Enums"]["app_role"]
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
      user_song_interactions: {
        Row: {
          created_at: string
          id: string
          interaction_type: string
          song_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          interaction_type: string
          song_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          interaction_type?: string
          song_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_song_interactions_song_id_fkey"
            columns: ["song_id"]
            isOneToOne: false
            referencedRelation: "songs"
            referencedColumns: ["id"]
          },
        ]
      }
      user_song_plays: {
        Row: {
          created_at: string
          first_played_at: string
          id: string
          last_played_at: string
          play_count: number
          song_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          first_played_at?: string
          id?: string
          last_played_at?: string
          play_count?: number
          song_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          first_played_at?: string
          id?: string
          last_played_at?: string
          play_count?: number
          song_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      word_pools: {
        Row: {
          created_at: string
          id: string
          type: string
          value: string
          weight: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          type: string
          value: string
          weight?: number | null
        }
        Update: {
          created_at?: string
          id?: string
          type?: string
          value?: string
          weight?: number | null
        }
        Relationships: []
      }
      workout_batches: {
        Row: {
          bpm_max: number
          bpm_min: number
          class_type: string
          created_at: string
          created_by: string
          extra_direction: string | null
          genres: string[]
          id: string
          length_seconds: number
          name: string
          quantity: number
          segment: string
          vocal_mode: string
        }
        ComputedFields: never
        Insert: {
          bpm_max: number
          bpm_min: number
          class_type: string
          created_at?: string
          created_by?: string
          extra_direction?: string | null
          genres?: string[]
          id?: string
          length_seconds?: number
          name: string
          quantity?: number
          segment?: string
          vocal_mode?: string
        }
        Update: {
          bpm_max?: number
          bpm_min?: number
          class_type?: string
          created_at?: string
          created_by?: string
          extra_direction?: string | null
          genres?: string[]
          id?: string
          length_seconds?: number
          name?: string
          quantity?: number
          segment?: string
          vocal_mode?: string
        }
        Relationships: []
      }
      workout_set_tracks: {
        Row: {
          id: string
          position: number
          segment: string
          set_id: string
          track_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          position: number
          segment?: string
          set_id: string
          track_id: string
        }
        Update: {
          id?: string
          position?: number
          segment?: string
          set_id?: string
          track_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_set_tracks_set_id_fkey"
            columns: ["set_id"]
            isOneToOne: false
            referencedRelation: "workout_sets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workout_set_tracks_track_id_fkey"
            columns: ["track_id"]
            isOneToOne: false
            referencedRelation: "workout_tracks"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_sets: {
        Row: {
          class_type: string
          created_at: string
          created_by: string
          id: string
          name: string
          target_minutes: number
        }
        ComputedFields: never
        Insert: {
          class_type: string
          created_at?: string
          created_by?: string
          id?: string
          name: string
          target_minutes: number
        }
        Update: {
          class_type?: string
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          target_minutes?: number
        }
        Relationships: []
      }
      workout_settings: {
        Row: {
          credits_per_minute: number | null
          fallback_plan: string | null
          id: boolean
          monthly_minute_limit: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          credits_per_minute?: number | null
          fallback_plan?: string | null
          id?: boolean
          monthly_minute_limit?: number
          updated_at?: string
        }
        Update: {
          credits_per_minute?: number | null
          fallback_plan?: string | null
          id?: boolean
          monthly_minute_limit?: number
          updated_at?: string
        }
        Relationships: []
      }
      workout_tracks: {
        Row: {
          actual_duration_seconds: number | null
          attempts: number
          batch_id: string | null
          bpm_source: string | null
          class_type: string
          content_hash: string | null
          created_at: string
          created_by: string
          credits_used: number | null
          downloaded_on: string | null
          error: string | null
          extra_class_types: string[]
          generated_at: string | null
          genre: string
          id: string
          measured_bpm: number | null
          model_id: string | null
          next_attempt_at: string | null
          notes: string | null
          origin: string
          original_filename: string | null
          prompt: string
          provider: string | null
          provider_plan: string | null
          provider_plan_source: string | null
          provider_request_id: string | null
          requested_length_seconds: number | null
          review_status: string
          rights_confirmation: string | null
          rights_confirmed_at: string | null
          rights_confirmed_by: string | null
          segment: string
          source_url: string | null
          started_at: string | null
          status: string
          storage_path: string | null
          target_bpm: number | null
          title: string
          updated_at: string
          uploaded_at: string | null
          uploaded_by: string | null
          uploaded_by_email: string | null
          vocal_mode: string
        }
        ComputedFields: never
        Insert: {
          actual_duration_seconds?: number | null
          attempts?: number
          batch_id?: string | null
          bpm_source?: string | null
          class_type: string
          content_hash?: string | null
          created_at?: string
          created_by?: string
          credits_used?: number | null
          downloaded_on?: string | null
          error?: string | null
          extra_class_types?: string[]
          generated_at?: string | null
          genre: string
          id?: string
          measured_bpm?: number | null
          model_id?: string | null
          next_attempt_at?: string | null
          notes?: string | null
          origin?: string
          original_filename?: string | null
          prompt: string
          provider?: string | null
          provider_plan?: string | null
          provider_plan_source?: string | null
          provider_request_id?: string | null
          requested_length_seconds?: number | null
          review_status?: string
          rights_confirmation?: string | null
          rights_confirmed_at?: string | null
          rights_confirmed_by?: string | null
          segment?: string
          source_url?: string | null
          started_at?: string | null
          status?: string
          storage_path?: string | null
          target_bpm?: number | null
          title: string
          updated_at?: string
          uploaded_at?: string | null
          uploaded_by?: string | null
          uploaded_by_email?: string | null
          vocal_mode?: string
        }
        Update: {
          actual_duration_seconds?: number | null
          attempts?: number
          batch_id?: string | null
          bpm_source?: string | null
          class_type?: string
          content_hash?: string | null
          created_at?: string
          created_by?: string
          credits_used?: number | null
          downloaded_on?: string | null
          error?: string | null
          extra_class_types?: string[]
          generated_at?: string | null
          genre?: string
          id?: string
          measured_bpm?: number | null
          model_id?: string | null
          next_attempt_at?: string | null
          notes?: string | null
          origin?: string
          original_filename?: string | null
          prompt?: string
          provider?: string | null
          provider_plan?: string | null
          provider_plan_source?: string | null
          provider_request_id?: string | null
          requested_length_seconds?: number | null
          review_status?: string
          rights_confirmation?: string | null
          rights_confirmed_at?: string | null
          rights_confirmed_by?: string | null
          segment?: string
          source_url?: string | null
          started_at?: string | null
          status?: string
          storage_path?: string | null
          target_bpm?: number | null
          title?: string
          updated_at?: string
          uploaded_at?: string | null
          uploaded_by?: string | null
          uploaded_by_email?: string | null
          vocal_mode?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_tracks_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "workout_batches"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      commission_track: { Args: { p_station: string }; Returns: string }
      get_admin_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      get_current_user_email: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      library_genres: {
        Args: Record<PropertyKey, never>
        Returns: {
          genre: string
          n: number
        }[]
      }
      next_track: {
        Args: {
          p_exclude?: string[]
          p_genres?: string[]
          p_mood?: string
          p_station?: string
        }
        Returns: {
          commissioned_by: string | null
          created_at: string
          description: string | null
          genre: string
          holiday: string | null
          id: string
          image_url: string | null
          is_public: boolean | null
          mood: string | null
          original_song_id: string | null
          prompt: string
          requested_by: string | null
          resubmission_succeeded_at: string | null
          resubmitted_at: string | null
          station_id: string | null
          status: string
          storage_path: string | null
          suno_id: string | null
          title: string | null
          updated_at: string
          url: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "songs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      record_feedback: {
        Args: { p_signal: string; p_song: string; p_station: string }
        Returns: Json
      }
      seed_premade_songs: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      system_update_song: {
        Args: { song_id: string; update_data: Json }
        Returns: boolean
      }
      track_song_play: {
        Args: { _song_id: string; _user_id?: string }
        Returns: undefined
      }
      workout_claim_track: {
        Args: { p_max_concurrent?: number; p_track?: string }
        Returns: {
          actual_duration_seconds: number | null
          attempts: number
          batch_id: string | null
          bpm_source: string | null
          class_type: string
          content_hash: string | null
          created_at: string
          created_by: string
          credits_used: number | null
          downloaded_on: string | null
          error: string | null
          extra_class_types: string[]
          generated_at: string | null
          genre: string
          id: string
          measured_bpm: number | null
          model_id: string | null
          next_attempt_at: string | null
          notes: string | null
          origin: string
          original_filename: string | null
          prompt: string
          provider: string | null
          provider_plan: string | null
          provider_plan_source: string | null
          provider_request_id: string | null
          requested_length_seconds: number | null
          review_status: string
          rights_confirmation: string | null
          rights_confirmed_at: string | null
          rights_confirmed_by: string | null
          segment: string
          source_url: string | null
          started_at: string | null
          status: string
          storage_path: string | null
          target_bpm: number | null
          title: string
          updated_at: string
          uploaded_at: string | null
          uploaded_by: string | null
          uploaded_by_email: string | null
          vocal_mode: string
        }[]
        SetofOptions: {
          from: "*"
          to: "workout_tracks"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      workout_sweep_stuck: { Args: Record<PropertyKey, never>; Returns: number }
    }
    Enums: {
      app_role: "admin" | "user"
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
      app_role: ["admin", "user"],
    },
  },
} as const
