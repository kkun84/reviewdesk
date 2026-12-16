{
  description = "Swarm Reviewの開発環境";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];

      forAll =
        f:
        nixpkgs.lib.genAttrs systems (
          system:
          f (
            import nixpkgs {
              inherit system;
              config.allowUnfreePredicate = pkg: builtins.elem (nixpkgs.lib.getName pkg) [ "vscode" ];
            }
          )
        );

      # 素の開発環境とE2E用の環境で共通の道具。
      basePackages = pkgs: [
        pkgs.nodejs_24
        pkgs.pnpm_12
        pkgs.git
        pkgs.shellcheck
        pkgs.actionlint
      ];
    in
    {
      devShells = forAll (pkgs: {
        default = pkgs.mkShellNoCC { packages = basePackages pkgs; };

        # E2Eは本物のエディタを動かす。LinuxではnixpkgsのVS Codeを使う。
        # VSCodiumは1.143で更新が止まっているため使わず、vscodeだけunfreeを許可する。
        # このバージョンが最低の対応バージョンでもある(package.jsonのengines.vscode)。
        # Linux以外では環境変数を渡さず、E2Eが最新のVS Codeをダウンロードする。
        evidence = pkgs.mkShellNoCC {
          packages = basePackages pkgs ++ [ pkgs.xvfb-run pkgs.chromium pkgs.ffmpeg-full (pkgs.python3.withPackages (p: [ p.pillow ])) pkgs.noto-fonts-cjk-sans ];
          VSCODE_EXECUTABLE = "${pkgs.vscode}/lib/vscode/code";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.noto-fonts-cjk-sans pkgs.dejavu_fonts ]; };
        };
        e2e = pkgs.mkShellNoCC {
          packages =
            basePackages pkgs
            ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
              pkgs.vscode
              pkgs.xvfb-run
            ];
          env = pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
            VSCODE_EXECUTABLE = "${pkgs.vscode}/lib/vscode/code";
          };
        };
      });

      formatter = forAll (pkgs: pkgs.nixfmt);

      # devShellが壊れていないことをnix flake checkで確かめる。
      checks = nixpkgs.lib.genAttrs systems (system: {
        default = self.devShells.${system}.default;
        e2e = self.devShells.${system}.e2e;
      });
    };
}
