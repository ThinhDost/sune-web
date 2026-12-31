ALTER TABLE operations DROP CONSTRAINT IF EXISTS operations_tool_check;
ALTER TABLE operations ADD CONSTRAINT operations_tool_check
  CHECK (tool IN ('send_message','save_world','run_command','stage_event_scene','rollback_scene','stage_schematic'));
