import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import CancellableTaskManager from './cancellableTaskManager.js';
import CommandHelper from './commandHelper.js';

export class CommandSubprocess {
    private subprocess: Gio.Subprocess | null = null;
    private stdoutStream: Gio.InputStream | null = null;
    private stderrStream: Gio.InputStream | null = null;

    static async run(
        command: string,
        cancellableTaskManager?: CancellableTaskManager<boolean>
    ): Promise<string> {
        const commandSubprocess = new CommandSubprocess();
        return commandSubprocess.runCommandInstance(command, cancellableTaskManager);
    }

    private async runCommandInstance(
        command: string,
        cancellableTaskManager?: CancellableTaskManager<boolean>
    ): Promise<string> {
        const [ok, argv] = GLib.shell_parse_argv(command);
        if(!ok || !argv || argv.length === 0) {
            throw new Error(`Failed to parse command: "${command}"`);
        }
        const cancellable = cancellableTaskManager?.cancellable || null;

        const flags =
            Gio.SubprocessFlags.STDOUT_PIPE |
            Gio.SubprocessFlags.STDERR_PIPE |
            Gio.SubprocessFlags.INHERIT_FDS;

        this.subprocess = new Gio.Subprocess({ argv, flags });

        try {
            const init = this.subprocess.init(cancellable);
            if(!init) {
                throw new Error(`Failed to initialize CommandSubprocess: '${command}'`);
            }
        } catch(e: any) {
            this.destroy();
            throw new Error(`Failed to initialize CommandSubprocess: '${command}' - ${e.message}`);
        }
        cancellableTaskManager?.setSubprocess(this.subprocess);

        this.stdoutStream = this.subprocess.get_stdout_pipe();
        this.stderrStream = this.subprocess.get_stderr_pipe();

        try {
            const stdoutPromise = CommandHelper.readAll(this.stdoutStream, cancellable);
            const stderrPromise = CommandHelper.readAll(this.stderrStream, cancellable);

            const waitPromise = new Promise<number>((resolve, reject) => {
                this.subprocess!.wait_async(cancellable, (_source, res) => {
                    try {
                        if(!this.subprocess!.wait_finish(res)) {
                            reject(new Error('Wait failed'));
                        } else if(this.subprocess!.get_if_exited()) {
                            resolve(this.subprocess!.get_exit_status());
                        } else {
                            reject(
                                new Error('CommandSubprocess terminated before exiting normally')
                            );
                        }
                    } catch(e) {
                        reject(e);
                    }
                });
            });

            const [exitStatus, stdoutContent, stderrContent] = await Promise.all([
                waitPromise,
                stdoutPromise,
                stderrPromise,
            ]);

            if(exitStatus !== 0) {
                throw new Error(
                    `CommandSubprocess failed with exit status ${exitStatus}: ${stderrContent}`
                );
            }

            if(!stdoutContent) {
                throw new Error('No output');
            }

            return stdoutContent;
        } catch(e: any) {
            throw new Error(`Failed to run CommandSubprocess: ${e.message}`);
        } finally {
            this.destroy();
        }
    }

    private destroy() {
        if(!this.subprocess && !this.stdoutStream && !this.stderrStream) {
            return;
        }

        /*! The subprocess may already have exited or been cancelled before cleanup; force_exit() is best-effort so teardown does not turn that race into user-visible log noise. */
        try {
            this.subprocess?.force_exit();
        } catch(e: any) {
            /* empty */
        }
        this.subprocess = null;

        try {
            this.stdoutStream?.close(null);
        } catch(e: any) {
            /* empty */
        }
        this.stdoutStream = null;

        try {
            this.stderrStream?.close(null);
        } catch(e: any) {
            /* empty */
        }
        this.stderrStream = null;
    }
}

export default CommandSubprocess;
