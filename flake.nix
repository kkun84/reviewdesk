{
  description = "Reviewdeskの開発環境";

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

      # nixpkgsのvscodeの取り元のupdate.code.visualstudio.comは、クラウドの作業環境から繋がらないことがある。
      # Microsoftの公式のaptリポジトリにある、同じバージョンの.debから作る。
      vscode =
        pkgs:
        let
          deb =
            {
              x86_64-linux = {
                file = "code_1.150.0-1796795979_amd64.deb";
                sha256 = "62f0f3444fd6da00b5cbb5112e35c32d974913be7d19aa9c3b42eafc20dd706e";
              };
              aarch64-linux = {
                file = "code_1.150.0-1796796028_arm64.deb";
                sha256 = "1993b01db5776d0bdfa79244ff74debd0328fa37ce0f99260bc58532a74825a3";
              };
            }
            .${pkgs.stdenv.hostPlatform.system};
        in
        pkgs.vscode.overrideAttrs (old: {
          version = "1.150.0";
          src = pkgs.fetchurl {
            url = "https://packages.microsoft.com/repos/code/pool/main/c/code/${deb.file}";
            inherit (deb) sha256;
          };
          nativeBuildInputs = old.nativeBuildInputs ++ [ pkgs.dpkg ];
          sourceRoot = "usr/share/code";
          unpackCmd = "dpkg-deb --fsys-tarfile $curSrc | tar --extract --no-same-owner --no-same-permissions ./usr/share/code";
          # .debには、node_modules.asarに載っている隠しファイルが4つ無く、nixpkgsのpostPatchの展開が失敗する。
          # postFixupはその展開に頼る。どちらもE2Eを動かすだけなら要らない。
          postPatch = "";
          postFixup = "";
        });

      # 素の開発環境とE2E用の環境で共通のツール。
      basePackages = pkgs: [
        pkgs.nodejs_24
        pkgs.pnpm_12
        pkgs.git
        pkgs.python3
        pkgs.shellcheck
        pkgs.actionlint
      ];
    in
    {
      devShells = forAll (pkgs: {
        default = pkgs.mkShellNoCC { packages = basePackages pkgs; };

        # E2Eは本物のエディタを動かす。Linuxでは、上のvscodeを使う。
        # VSCodiumは1.143で更新が止まっているため使わず、vscodeだけunfreeを許可する。
        # vscodeのバージョンは、最低の対応バージョン(package.jsonのengines.vscode)にする。
        # PowerShellは、書き出しスクリプトのテストで使う。
        # Linux以外では環境変数を渡さず、E2Eが最新のVS Codeをダウンロードする。
        e2e = pkgs.mkShellNoCC {
          packages =
            basePackages pkgs
            ++ pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
              (vscode pkgs)
              pkgs.powershell
              pkgs.xvfb-run
            ];
          env = pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
            VSCODE_EXECUTABLE = "${vscode pkgs}/lib/vscode/code";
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
