export interface Judge0SubmissionRequest {
  language_id: number;
  source_code?: string;
  stdin?: string;
  additional_files?: string;
  compiler_options?: string;
  command_line_arguments?: string;
  cpu_time_limit: number;
  wall_time_limit: number;
  memory_limit: number;
  enable_network: boolean;
  max_processes_and_or_threads?: number;
  max_file_size?: number;
  redirect_stderr_to_stdout: false;
}

export interface Judge0ConfigInfo {
  max_cpu_time_limit: number;
  max_wall_time_limit: number;
  max_memory_limit: number;
  max_max_processes_and_or_threads: number;
  max_max_file_size: number;
  allow_enable_network: boolean;
}

export interface Judge0Status {
  id: number;
  description: string;
}

export interface Judge0Submission {
  token?: string;
  status?: Judge0Status;
  language_id?: number;
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  exit_code?: number | null;
  time?: string | null;
  memory?: number | null;
}

export interface Judge0Language {
  id: number;
  name: string;
  is_archived?: boolean;
  compile_cmd?: string | null;
}
